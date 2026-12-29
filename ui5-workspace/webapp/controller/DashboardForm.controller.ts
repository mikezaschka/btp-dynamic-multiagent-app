import Controller from 'sap/ui/core/mvc/Controller';
import JSONModel from 'sap/ui/model/json/JSONModel';
import Event from 'sap/ui/base/Event';
import Control from 'sap/ui/core/Control';
import { toast } from '@cinque/ui/dist/toast';
import { ApiError, request } from '../service/Api';
import { agentChoices, check, failure, firstAgent, formOf, lengthText, moved, patchBody, rowsOf, saveBody, type Agent, type Dashboard, type Form, type Row } from '../model/dashboards';

const API = '/chat/api/my/dashboards';
const FIELDS = ['title', 'description', 'agent', 'prompt', 'stale'];
const NO_FORM = {open: false, id: '', title: '', description: '', agent_ref: '', prompt: '', mode: 'manual', stale: '60', agents: [], none: false, rows: [], length: '', titleError: '', descriptionError: '', agentError: '', promptError: '', staleError: '', error: '', busy: false};
/** A dashboard of an answer, and what is known of how it came about. */
export interface Drawn { file: string; title: string; prompt: string; agent: string; asked: string[] }

/**
 * The form that saves a dashboard of an answer, and changes a saved one. It is
 * opened beside a conversation and from the page of a dashboard, so it stands
 * beside both. This controller holds the part of the model under
 * /dashboardForm.
 *
 * @namespace agent.workspace.controller
 */
export default class DashboardForm extends Controller {
  private drawn?: Drawn;
  private base?: Dashboard;
  private done?: (d: Dashboard) => void;
  private before = '';
  private version = 0;

  private model(): JSONModel { return this.getOwnerComponent()!.getModel() as JSONModel; }
  private get(path: string): any { return this.model().getProperty(`/dashboardForm/${path}`); }
  private set(path: string, value: any) { this.model().setProperty(`/dashboardForm/${path}`, value); }
  private text(e: unknown, own: string): string { return e instanceof ApiError && e.status < 500 ? e.message : own; }
  private form(): Form { const {title, description, agent_ref, prompt, mode, stale} = this.get('') || {}; return {title, description, agent_ref, prompt, mode, stale: String(stale)}; }
  private state(): string { return JSON.stringify([this.form(), this.get('rows')]); }

  /** Saves a dashboard of an answer. */
  save(drawn: Drawn, done: (d: Dashboard) => void): void {
    this.drawn = drawn; this.base = undefined;
    void this.openWith({title: drawn.title.slice(0, 120), prompt: drawn.prompt}, [], done);
  }
  edit(d: Dashboard, done: (d: Dashboard) => void): void {
    this.drawn = undefined; this.base = d;
    void this.openWith({...formOf(d), id: d.id}, rowsOf(d), done);
  }
  leave(): void { this.version++; this.done = undefined; if (this.get('open')) this.model().setProperty('/dashboardForm', {...NO_FORM}); this.onAskClose(); }

  private async openWith(form: object, rows: Row[], done: (d: Dashboard) => void) {
    const version = ++this.version, current = this.base?.agent;
    this.done = done;
    this.model().setProperty('/dashboardForm', {...NO_FORM, ...form, rows, agents: agentChoices([], current), open: true});
    this.set('length', lengthText(this.get('prompt'))); this.before = this.state();
    try {
      const offered = await request<Agent[]>(`${API}/agents`);
      if (version !== this.version) return;
      const untouched = this.state() === this.before;
      this.set('agents', agentChoices(offered, current)); this.set('none', !offered.length);
      if (this.drawn && !this.get('agent_ref')) this.set('agent_ref', firstAgent(offered, this.drawn.agent, this.drawn.asked));
      if (untouched) this.before = this.state();
    } catch (e) { if (version === this.version) this.set('error', this.text(e, 'The agents could not be loaded.')); }
  }

  onInput(): void {
    for (const field of FIELDS) this.set(`${field}Error`, '');
    this.set('error', ''); this.set('length', lengthText(this.get('prompt') || ''));
  }
  onReorder(event: Event): void {
    const id = (event.getParameter('item' as never) as Control).getBindingContext()!.getProperty('id');
    this.set('rows', moved(this.get('rows'), id, event.getParameter('index' as never) as number));
  }

  /** The dialog cannot refuse to close, so with something unsaved it opens again under the question. */
  onFormClose(): void {
    if (!this.get('busy') && this.state() === this.before) { this.set('open', false); return; }
    this.set('open', true);
    if (!this.get('busy')) this.set('ask', true);
  }
  onFormCancel(): void { this.set('open', false); this.onFormClose(); }
  onAskClose(): void { this.set('ask', false); }
  onAskOk(): void { this.onAskClose(); this.set('open', false); }

  async onSave(): Promise<void> {
    if (this.get('busy')) return;
    const form = this.form(), errors = check(form), done = this.done;
    this.onInput();
    for (const [field, text] of Object.entries(errors)) this.set(`${field}Error`, text);
    const first = Object.keys(errors)[0];
    if (first) { this.focus(first); return; }
    this.set('busy', true);
    try {
      const saved = this.base ? await this.patch(form) : await request<Dashboard>(`${API}/from-file`, 'POST', saveBody(this.drawn!.file, form));
      if (saved === 'changed') { this.set('error', 'This dashboard was changed elsewhere in the meantime. What you wrote is still here: save again to put it in place.'); return; }
      this.set('open', false);
      if (saved) done?.(saved);
      if (this.base) toast.success('Dashboard saved.');
    } catch (e) {
      const {to, text} = failure(e instanceof ApiError ? e.status : 0, this.text(e, 'The dashboard could not be saved. Try again.'));
      this.set(to === 'form' ? 'error' : `${to}Error`, text);
      if (to !== 'form') this.focus(to);
    } finally { this.set('busy', false); }
  }
  /**
   * A refresh moves the stamp of a dashboard too. Then nothing the reader saw
   * is different, and the change is sent once more; a change by hand is said.
   */
  private async patch(form: Form): Promise<Dashboard | 'changed' | undefined> {
    const path = `${API}/${encodeURIComponent(this.base!.id)}`;
    for (let again = true; ; again = false) {
      const body = patchBody(this.base!, form, this.get('rows'));
      if (!body) return undefined;
      try { return await request<Dashboard>(path, 'PATCH', body); }
      catch (e) {
        if (!(e instanceof ApiError && e.status === 409)) throw e;
        const now = await request<Dashboard>(path), same = now.revision === this.base!.revision;
        this.base = now;
        if (!same || !again) return 'changed';
      }
    }
  }
  private focus(field: string) { (this.byId(`form-${field}`) as Control).focus(); }
}
