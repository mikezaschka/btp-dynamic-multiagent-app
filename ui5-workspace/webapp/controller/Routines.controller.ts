import Controller from 'sap/ui/core/mvc/Controller';
import JSONModel from 'sap/ui/model/json/JSONModel';
import Event from 'sap/ui/base/Event';
import Control from 'sap/ui/core/Control';
import { toast } from '@cinque/ui/dist/toast';
import { ApiError, request } from '../service/Api';
import Beat from '../model/Beat';
import { agentChoices, bodyOf, check, failure, formOf, lengthText, localOffset, rowView, switched, type Form, type Routine } from '../model/routines';

const API = '/chat/api/my/routines';
/** While a routine runs the list is read on every beat, otherwise once a minute: the schedule may have started one. */
const EVERY = 5000, QUIET_BEATS = 12;
const NO_FORM = {open: false, id: '', name: '', agent_ref: '', prompt: '', kind: 'daily', weekday: '0', time: '', enabled: true, agents: [], length: '', nameError: '', agentError: '', promptError: '', timeError: '', error: '', busy: false};

/**
 * Prompts that run by themselves. Each run is a conversation of its own, as
 * the reader but without their sign-in. This controller holds the part of
 * the model under /routines.
 *
 * @namespace agent.workspace.controller
 */
export default class Routines extends Controller {
  private rows: Routine[] = [];
  private max = 5;
  private active = false;
  private version = 0;
  private beat?: Beat;
  private quiet = 0;
  private busy = new Set<string>();
  private errors = new Map<string, string>();
  private saved = '';
  private action?: () => Promise<void> | void;

  private model(): JSONModel { return this.getOwnerComponent()!.getModel() as JSONModel; }
  private get(path: string): any { return this.model().getProperty(`/routines/${path}`); }
  private set(path: string, value: any) { this.model().setProperty(`/routines/${path}`, value); }
  private text(e: unknown, own: string): string { return e instanceof ApiError && e.status < 500 ? e.message : own; }
  private routine(event: Event): Routine { const id = (event.getSource() as Control).getBindingContext()!.getProperty('id'); return this.rows.find(r => r.id === id)!; }

  onExit(): void { this.beat?.stop(); }
  start(max: number): void { this.max = max || this.max; }

  async open(): Promise<void> {
    this.active = true;
    await this.load();
    this.beat ||= new Beat(() => this.onBeat(), EVERY);
  }
  leave(): void { this.active = false; this.beat?.stop(); this.beat = undefined; this.set('form', {...NO_FORM}); this.onAskClose(); }

  private async onBeat() {
    if (!this.active || !(this.rows.some(r => r.last_status === 'running') || ++this.quiet >= QUIET_BEATS)) return;
    this.quiet = 0; await this.load();
  }
  private async load() {
    const version = ++this.version;
    try {
      const rows = await request<Routine[]>(API);
      if (version !== this.version) return;
      this.rows = rows; this.set('loaded', true); this.set('error', ''); this.show();
    } catch (e) {
      if (version !== this.version) return;
      if (e instanceof ApiError && e.status === 401) { this.set('expired', true); this.beat?.stop(); }
      this.set('error', this.text(e, 'Your routines could not be loaded.'));
    }
  }
  private show() {
    const now = new Date(), offset = localOffset(now);
    this.set('rows', this.rows.map(r => rowView(r, now, offset, this.busy.has(r.id), this.errors.get(r.id))));
    this.set('count', this.rows.length ? `${this.rows.length} of ${this.max}` : ''); this.set('full', this.rows.length >= this.max);
  }
  onRetry(): void { if (this.get('expired')) window.location.reload(); else void this.load(); }

  // ---------------------------------------------------------------- one routine in the list

  /** One change to a routine; what the server refused is said on its card. */
  private async change(r: Routine, call: () => Promise<any>, own: string) {
    if (this.busy.has(r.id)) return;
    this.busy.add(r.id); this.errors.delete(r.id); this.show();
    try { await call(); } catch (e) { this.errors.set(r.id, this.text(e, own)); }
    this.busy.delete(r.id);
    await this.load(); this.show();
  }
  onSwitch(event: Event): void {
    const r = this.routine(event), on = (event.getSource() as any).getChecked();
    void this.change(r, () => request(`${API}/${encodeURIComponent(r.id)}`, 'PUT', switched(r, on)), 'The routine could not be switched. Try again.');
  }
  onRun(event: Event): void {
    const r = this.routine(event);
    void this.change(r, () => request(`${API}/${encodeURIComponent(r.id)}/run`, 'POST'), 'The routine could not be started. Try again.');
  }
  onDelete(event: Event): void {
    const r = this.routine(event);
    this.ask('Delete this routine?', `“${r.name}” does not run any more. The conversations it made stay.`, 'Delete',
      () => this.change(r, async () => { await request(`${API}/${encodeURIComponent(r.id)}`, 'DELETE'); toast('Routine deleted.'); }, 'The routine could not be deleted. Try again.'));
  }

  // ---------------------------------------------------------------- the form

  onNew(): void { void this.edit(); }
  onEdit(event: Event): void { void this.edit(this.routine(event)); }
  private async edit(r?: Routine) {
    const form = formOf(r, localOffset(new Date()));
    this.saved = JSON.stringify(form);
    this.set('form', {...NO_FORM, ...form, id: r?.id || '', agents: agentChoices([], [], r), length: lengthText(form.prompt), open: true});
    try {
      const [mine, catalog] = await Promise.all([request('/chat/api/my/agents'), request('/chat/api/catalog?access=basic')]);
      if (this.get('form/open')) this.set('form/agents', agentChoices(mine, catalog.agents, r));
    } catch { this.set('form/error', 'The agents could not be loaded. You can still use the orchestrator.'); }
  }
  private form(): Form { const {name, agent_ref, prompt, kind, weekday, time, enabled} = this.get('form'); return {name, agent_ref, prompt, kind, weekday, time, enabled}; }
  onInput(): void {
    for (const field of ['nameError', 'agentError', 'promptError', 'timeError', 'error']) this.set(`form/${field}`, '');
    this.set('form/length', lengthText(this.get('form/prompt') || ''));
  }

  /** The dialog cannot refuse to close, so with something unsaved it opens again under the question. */
  onFormClose(): void {
    const busy = this.get('form/busy');
    if (!busy && JSON.stringify(this.form()) === this.saved) { this.set('form/open', false); return; }
    this.set('form/open', true);
    if (!busy) this.ask('Discard changes?', 'What you wrote is not saved.', 'Discard', () => this.set('form/open', false));
  }
  onFormCancel(): void { this.set('form/open', false); this.onFormClose(); }

  async onSave(): Promise<void> {
    const form = this.form(), id = this.get('form/id');
    if (this.get('form/busy')) return;
    const errors = check(form, this.rows.filter(r => r.id !== id).map(r => r.name));
    this.onInput();
    for (const [field, text] of Object.entries(errors)) this.set(`form/${field}Error`, text);
    const first = Object.keys(errors)[0];
    if (first) { (this.byId(`form-${first}`) as Control).focus(); return; }
    this.set('form/busy', true);
    try {
      await request(id ? `${API}/${encodeURIComponent(id)}` : API, id ? 'PUT' : 'POST', bodyOf(form, localOffset(new Date())));
      this.errors.delete(id); this.set('form/open', false);
      toast.success(id ? 'Routine saved.' : 'Routine added.');
      await this.load();
    } catch (e) {
      const {to, text} = failure(e instanceof ApiError ? e.status : 0, this.text(e, 'The routine could not be saved. Try again.'));
      this.set(to === 'form' ? 'form/error' : `form/${to}Error`, text);
      if (to !== 'form') (this.byId(`form-${to}`) as Control).focus();
    } finally { this.set('form/busy', false); }
  }

  private ask(title: string, text: string, label: string, action: () => Promise<void> | void) { this.action = action; this.set('ask', {open: true, title, text, label}); }
  onAskClose(): void { this.action = undefined; this.set('ask/open', false); }
  onAskOk(): void { const action = this.action; this.onAskClose(); void action?.(); }
}
