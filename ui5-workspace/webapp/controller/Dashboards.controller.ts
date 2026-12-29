import Event from 'sap/ui/base/Event';
import { toast } from '@cinque/ui/dist/toast';
import { ApiError, request } from '../service/Api';
import Beat from '../model/Beat';
import WidgetHost from './WidgetHost';
import { agentText, MAX, refreshOnOpen, rowView, stateOf, type Dashboard, type Summary } from '../model/dashboards';
import { savedViews } from '../model/widgets';

const API = '/chat/api/my/dashboards';
const POLL = 2000;
const NO_PAGE = {id: '', title: '', description: '', agent: '', usable: false, variant: 'neutral', state: '', since: '', running: false, error: '', signIn: false, loaded: false, has: false, missing: '', failed: '', widgets: []};
export interface Hooks { edit: (d: Dashboard, saved: (d: Dashboard) => void) => void; list: () => void; connectors: () => void; start: () => void }

/**
 * The reader's saved dashboards, and one of them with its data. A refresh is a
 * run of its agent as the reader; while it goes on, its state is read every two
 * seconds and the data there is stays. This controller holds the part of the
 * model under /dashboards.
 *
 * @namespace agent.workspace.controller
 */
export default class Dashboards extends WidgetHost {
  protected at = '/dashboards/page/widgets';
  private hooks: Hooks;
  private shown?: Dashboard;
  private active = false;
  private version = 0;
  private beat?: Beat;
  /** The reader asked for the refresh that runs, so its end is said. */
  private asked = false;
  private action?: () => Promise<void> | void;

  private get(path: string): any { return this.model().getProperty(`/dashboards/${path}`); }
  private set(path: string, value: any) { this.model().setProperty(`/dashboards/${path}`, value); }
  private text(e: unknown, own: string): string { return e instanceof ApiError && e.status < 500 ? e.message : own; }
  private path(rest = ''): string { return `${API}/${encodeURIComponent(this.get('selected'))}${rest}`; }

  onExit(): void { this.beat?.stop(); }
  start(hooks: Hooks): void { this.hooks = hooks; }

  async open(id: string): Promise<void> {
    this.active = true; this.quiet(); this.shown = undefined; this.asked = false; this.version++;
    this.set('selected', id); this.set('page', {...NO_PAGE, id});
    await (id ? this.read(true) : this.load());
  }
  leave(): void { this.active = false; this.version++; this.quiet(); this.onAskClose(); }
  private quiet() { this.beat?.stop(); this.beat = undefined; }

  // ---------------------------------------------------------------- the list

  private async load() {
    const version = this.version;
    try {
      const rows = await request<Summary[]>(API);
      if (version !== this.version) return;
      const now = new Date();
      this.set('rows', rows.map(r => rowView(r, now))); this.set('count', rows.length ? `${rows.length} of ${MAX}` : '');
      this.set('loaded', true); this.set('error', '');
      // One that is refreshing changes by itself.
      if (rows.some(r => r.refreshing)) this.beat ||= new Beat(() => this.load(), POLL); else this.quiet();
    } catch (e) {
      if (version !== this.version) return;
      this.quiet(); this.failed(e); this.set('error', this.text(e, 'Your dashboards could not be loaded.'));
    }
  }
  private failed(e: unknown) { if (e instanceof ApiError && e.status === 401) this.set('expired', true); }
  onRetry(): void { if (this.get('expired')) window.location.reload(); else void this.open(this.get('selected')); }
  onStart(): void { this.hooks.start(); }
  onBack(): void { this.hooks.list(); }
  onConnectors(): void { this.hooks.connectors(); }

  // ---------------------------------------------------------------- one dashboard

  /** `opened`: the reader came to it now; only then does it refresh by itself. */
  private async read(opened = false) {
    const version = this.version;
    try {
      const d = await request<Dashboard>(this.path());
      if (version !== this.version) return;
      this.take(d);
      if (opened && refreshOnOpen(d)) await this.refresh();
    } catch (e) {
      if (version !== this.version) return;
      this.quiet(); this.failed(e);
      const status = e instanceof ApiError ? e.status : 0;
      if (status === 404) this.gone();
      else if (status === 422) this.set('page/missing', 'broken');
      else this.set('page/failed', this.text(e, 'The dashboard could not be loaded.'));
    }
  }
  private gone() { this.quiet(); this.shown = undefined; this.set('page', {...NO_PAGE, id: this.get('selected'), missing: 'gone'}); }

  private take(d: Dashboard) {
    const before = this.shown;
    this.shown = d;
    this.set('page/id', d.id); this.set('page/title', d.title); this.set('page/description', d.description || ''); this.set('page/agent', agentText(d)); this.set('page/usable', d.agent.usable);
    this.set('page/has', !!d.snapshot); this.set('page/failed', ''); this.set('page/loaded', true);
    // The charts stay as they are until there is something new to draw.
    if (before?.snapshot?.id !== d.snapshot?.id || before?.revision !== d.revision) this.showWidgets(seen => d.snapshot ? savedViews(d.layout, d.snapshot.data, seen) : [], !before);
    this.state();
  }
  private state() {
    const d = this.shown!;
    for (const [key, value] of Object.entries(stateOf(d, new Date()))) this.set(`page/${key}`, value);
    if (d.refreshing) this.beat ||= new Beat(() => this.poll(), POLL); else this.quiet();
  }
  private async poll() {
    const version = this.version;
    try {
      const {snapshot_id, ...status} = await request<any>(this.path('/status'));
      if (version !== this.version || !this.shown) return;
      if (status.refreshing) return;
      this.quiet();
      // The stamp of the dashboard moved with the refresh, so it is read as a whole.
      await this.read();
      if (version !== this.version || !this.shown) return;
      if (this.asked && this.shown.last_refresh_status === 'ok') toast.success('Dashboard refreshed.');
      this.asked = false;
    } catch (e) {
      if (version !== this.version) return;
      if (e instanceof ApiError && e.status === 404) this.gone();
      else if (e instanceof ApiError && (e.status === 401 || e.status === 403)) { this.quiet(); this.failed(e); this.set('page/failed', e.message); }
      // Anything else: the next beat asks again.
    }
  }

  onRefresh(): void { this.asked = true; void this.refresh(); }
  private async refresh() {
    const version = this.version;
    if (!this.shown || this.shown.refreshing) return;
    const before = this.shown;
    this.shown = {...before, refreshing: true}; this.state(); this.set('page/failed', '');
    try { await request(this.path('/refresh'), 'POST'); }
    catch (e) {
      if (version !== this.version || !this.shown) return;
      const status = e instanceof ApiError ? e.status : 0;
      // One runs already, started elsewhere: this page follows it.
      if (status === 409) return;
      this.asked = false; this.failed(e);
      if (status === 404) { this.gone(); return; }
      this.shown = {...this.shown, refreshing: false}; this.state();
      this.set('page/failed', this.text(e, 'The refresh could not be started. Try again.'));
    }
  }

  onMenu(event: Event): void {
    const chosen = (event.getSource() as any).getValue();
    if (chosen === 'edit') this.hooks.edit(this.shown!, d => { if (this.active && this.shown?.id === d.id) this.take(d); });
    else if (chosen === 'delete') this.onDelete();
  }
  onDelete(): void {
    const id = this.get('selected'), title = this.shown?.title;
    this.ask('Delete this dashboard?', `${title ? `“${title}”` : 'It'} is deleted with its data. The conversation it came from stays.`, 'Delete', async () => {
      try {
        // Gone already is as good as deleted.
        await request(`${API}/${encodeURIComponent(id)}`, 'DELETE').catch(e => { if (!(e instanceof ApiError && e.status === 404)) throw e; });
        toast('Dashboard deleted.');
        if (this.active && this.get('selected') === id) this.hooks.list();
      } catch (e) { if (this.get('selected') === id) this.set('page/failed', this.text(e, 'The dashboard could not be deleted. Try again.')); }
    });
  }

  private ask(title: string, text: string, label: string, action: () => Promise<void> | void) { this.action = action; this.set('ask', {open: true, title, text, label}); }
  onAskClose(): void { this.action = undefined; this.set('ask/open', false); }
  onAskOk(): void { const action = this.action; this.onAskClose(); void action?.(); }
}
