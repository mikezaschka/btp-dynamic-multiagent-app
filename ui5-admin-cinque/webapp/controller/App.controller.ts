import Controller from 'sap/ui/core/mvc/Controller';
import type Event from 'sap/ui/base/Event';
import type Control from 'sap/ui/core/Control';
import { toast } from '@cinque/ui/dist/toast';
import type Component from '../Component';
import type { Look, Mode } from '../theme/looks';
import XMLView from 'sap/ui/core/mvc/XMLView';
import type Settings from './Settings.controller';
import Beat from '../model/Beat';
import { statusText, variant } from '../model/show';
import { editorAddress } from '../model/editor';

const NAV: Record<string, string> = {dataSource: 'dataCatalog', odataService: 'odataServices', inaQuery: 'inaQueries', agent: 'agents', skill: 'skills', workflow: 'workflows', run: 'runs', workflowRun: 'runs', workflowRuns: 'runs'};

/** @namespace agent.console.controller */
export default class App extends Controller {
  private beat?: Beat;
  private known?: Set<string>;
  private settings?: Promise<XMLView>;

  onInit(): void {
    const c = this.component(), router = c.getRouter();
    router.attachRouteMatched((event: Event) => {
      const name = event.getParameter('name' as never) as string;
      c.app().setProperty('/nav', NAV[name] || name);
      this.mark();
    });
    c.openSettings = tab => void this.openSettings(tab);
    c.flushSettings = async () => { await ((await this.settings)?.getController() as Settings | undefined)?.flush(); };
    c.closeSettings = () => { if (c.app().getProperty('/settings/open')) { c.app().setProperty('/settings/open', false); void this.leaveSettings(); } };
    // What says so stands on the page under them.
    for (const end of ['/expired', '/denied']) c.app().bindProperty(end).attachChange(() => c.closeSettings());
    this.keepPage();
    router.initialize();
    c.app().bindProperty('/folded').attachChange(() => { try { localStorage.setItem('console-folded', String(c.app().getProperty('/folded'))); } catch { /* A private window keeps nothing. */ } });
    c.service.whoami().then(me => c.app().setProperty('/principal', me.label || me.principal), e => this.refused(e));
    void this.poll();
    this.beat = new Beat(() => this.poll());
  }
  /**
   * The router takes every page out and puts it in again with each address. A
   * page that is there already stays: moved, it would lose the focus and how
   * far it was scrolled, as the list of agents when another one is opened.
   */
  private keepPage(): void {
    const pages = this.byId('pages') as any, add = pages.addContent.bind(pages), clear = pages.removeAllContent.bind(pages);
    pages.removeAllContent = () => [];
    pages.addContent = (page: Control) => { if (pages.getContent()[0] !== page) { clear(); add(page); } return pages; };
  }
  onAfterRendering(): void { this.mark(); }
  /** Says on the entry of the open page that it is the one, for the looks (theme/looks.css). */
  private mark(): void {
    const now = this.component().app().getProperty('/nav');
    document.querySelectorAll('cq-app-shell cq-sidebar-item[value]').forEach(e => e.toggleAttribute('data-here', e.getAttribute('value') === now));
  }
  onExit(): void { this.beat?.stop(); }
  private component(): Component { return this.getOwnerComponent() as Component; }
  private refused(e: any): void {
    if (e?.status === 401) this.component().app().setProperty('/expired', true);
    if (e?.status === 403) this.component().app().setProperty('/denied', true);
  }

  /** The runs that finished: a missed poll is no message, the next one repeats it. */
  private async poll(): Promise<void> {
    const app = this.component().app();
    if (app.getProperty('/expired') || app.getProperty('/denied')) return;
    try {
      const {items, unread_count} = await this.component().service.getNotifications();
      app.setProperty('/bell/items', items.map(i => ({...i, variant: variant(i.status), statusText: statusText(i.status)})));
      app.setProperty('/bell/unread', unread_count);
      const fresh = this.known ? items.filter(i => i.unread && !this.known!.has(i.run_id + i.finished_at)) : [];
      this.known = new Set(items.map(i => i.run_id + i.finished_at));
      if (fresh.length) (fresh.some(i => i.status === 'failed') ? toast.warning : toast.info)(fresh.length === 1 ? `${fresh[0].name}: ${statusText(fresh[0].status).toLowerCase()}` : `${fresh.length} runs finished`);
    } catch (e) { this.refused(e); }
  }
  async onBell(event: Event): Promise<void> {
    if (!(event.getSource() as any).getOpen()) return;
    const app = this.component().app();
    await this.poll();
    const newest = app.getProperty('/bell/items/0/finished_at');
    if (newest && app.getProperty('/bell/unread')) {
      try { await this.component().service.markNotificationsSeen(newest); app.setProperty('/bell/unread', 0); } catch { /* It stays new. */ }
    }
  }
  onBellItem(event: Event): void {
    const item = (event.getSource() as Control).getBindingContext('app')!.getObject() as any;
    this.component().app().setProperty('/bell/open', false); this.component().app().setProperty('/navOpen', false);
    this.component().getRouter().navTo(item.kind === 'workflow' ? 'workflowRun' : 'run', {id: item.run_id});
  }

  // ---------------------------------------------------------------- settings
  /** Over the page that is open, which stays as it is, with what is typed there. */
  private async openSettings(tab?: string): Promise<void> {
    const c = this.component(), app = c.app();
    this.settings ??= (c.runAsOwner(() => XMLView.create({viewName: 'agent.console.view.Settings', id: this.createId('settingsView')})) as Promise<XMLView>)
      .then(view => { (this.byId('settings') as any).addContent(view); return view; });
    app.setProperty('/navOpen', false); app.setProperty('/settings/open', true);
    ((await this.settings).getController() as Settings).enter(tab);
  }
  private async leaveSettings(): Promise<void> { ((await this.settings)?.getController() as Settings | undefined)?.leave(); }
  /** Closed: what is still open is saved. A dialog cannot refuse to close, so what could not be saved brings it back, after a question. */
  async onSettingsClosed(): Promise<void> {
    const c = this.component(), app = c.app();
    await c.flushSettings();
    if (app.getProperty('/settings/open')) return; // Opened again meanwhile.
    if (!app.getProperty('/settings/dirty')) { void this.leaveSettings(); return; }
    c.ask({title: 'Discard changes?', message: 'Something in the settings could not be saved.', action: 'Discard', destructive: true,
      go: () => { app.setProperty('/settings/dirty', false); void this.leaveSettings(); }, stay: () => app.setProperty('/settings/open', true)});
  }

  private place(value: string): void {
    // The highlight follows the address, which an open question may hold back.
    const side = this.byId('side') as any, now = this.component().app().getProperty('/nav');
    if (side && value !== now) side.setValue(now);
    this.component().getRouter().navTo(value, {}, false);
  }
  onPlace(event: Event): void { this.place(String((event.getSource() as any).getValue())); }
  onMenu(event: Event): void {
    const source = event.getSource() as any, value = String(source.getValue());
    if (value === 'settings') void this.openSettings();
    else if (value === 'tour') { const app = this.component().app(); app.setProperty('/navOpen', false); app.setProperty('/tour/open', true); }
    else if (value === 'editor') window.open(editorAddress(), '_blank', 'noopener');
    else if (value.startsWith('open:')) window.open(value.slice(5), '_blank', 'noopener');
  }
  onLook(event: Event): void { this.component().setLook((event.getSource() as any).getValue() as Look); }
  onMode(event: Event): void { this.component().setMode((event.getSource() as any).getValue() as Mode); }
  onYes(): void { this.component().answer(true); }
  onNo(): void { this.component().answer(false); }
  onReload(): void { this.component().discard(); window.location.reload(); }
}
