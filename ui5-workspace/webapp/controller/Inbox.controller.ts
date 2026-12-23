import Controller from 'sap/ui/core/mvc/Controller';
import JSONModel from 'sap/ui/model/json/JSONModel';
import UIComponent from 'sap/ui/core/UIComponent';
import Event from 'sap/ui/base/Event';
import Control from 'sap/ui/core/Control';
import { toast } from '@cinque/ui/dist/toast';
import { ApiError, request } from '../service/Api';
import Beat from '../model/Beat';
import {
  checkAnswer, checkNote, decisionBody, detailView, done, failure, nextSelection, rowView,
  type Decision, type InboxDetail, type InboxItem, type InboxTab
} from '../model/inbox';

const API = '/inbox/api';
/** Away from the inbox only the count is read, on every fourth beat: once a minute. */
const COUNT_EVERY = 4;

/**
 * What waits for a person: approvals and questions of the workflows. The
 * routes, the role check and the rules are those of /inbox/api; this controller
 * holds the part of the model under /inbox. The App controller owns the
 * addresses and says which item to show.
 *
 * @namespace agent.workspace.controller
 */
export default class Inbox extends Controller {
  private beat?: Beat;
  private beats = 0;
  private active = false;
  private version = 0;
  private listVersion = 0;
  private focusNext = false;
  /** What was typed and not sent yet, by item: it is there again when the item is. */
  private drafts = new Map<string, {note: string; answer: string}>();
  private narrow = window.matchMedia('(max-width: 52rem)');
  private narrowChanged = () => this.set('narrow', this.narrow.matches);

  private model(): JSONModel { return this.getOwnerComponent()!.getModel() as JSONModel; }
  private get(path: string): any { return this.model().getProperty(`/inbox/${path}`); }
  private set(path: string, value: any) { this.model().setProperty(`/inbox/${path}`, value); }

  onInit(): void { this.narrow.addEventListener('change', this.narrowChanged); this.narrowChanged(); }
  onExit(): void { this.beat?.stop(); this.narrow.removeEventListener('change', this.narrowChanged); }

  /** Called once, for a reader who may decide. */
  start(): void { void this.loadCount(); this.beat = new Beat(() => this.onBeat()); }

  /** Shows the inbox, with one item or none. */
  async open(id: string): Promise<void> {
    const entered = !this.active;
    this.active = true;
    const version = ++this.version;
    if (!id) this.set('detail', null);
    this.set('selected', id);
    const list = entered || !this.get('loaded') ? this.loadList() : Promise.resolve();
    if (id && this.get('detail')?.id !== id) await this.loadDetail(id, version);
    await list;
    if (this.focusNext) { this.focusNext = false; this.focusList(); }
  }
  leave(): void { this.active = false; this.version++; }

  private async onBeat() {
    this.beats++;
    if (this.get('sending')) return;
    if (this.active) { await this.loadList(); return; }
    if (this.beats % COUNT_EVERY === 0) await this.loadCount();
  }

  private async loadCount() {
    try { this.set('waiting', (await request(`${API}/count`)).waiting); } catch (e) { this.refused(e, true); }
  }

  private async loadList() {
    const version = ++this.listVersion, tab = this.get('tab') as InboxTab;
    try {
      const [items, count] = await Promise.all([request<InboxItem[]>(`${API}/items?status=${tab}`), request(`${API}/count`)]);
      if (version !== this.listVersion) return;
      this.set('rows', items.map(rowView)); this.set('waiting', count.waiting);
      this.set('loaded', true); this.set('error', '');
    } catch (e) { if (version === this.listVersion) this.refused(e); }
  }

  private async loadDetail(id: string, version = this.version) {
    this.set('detail', null); this.set('formError', '');
    try {
      const item = await request<InboxDetail>(`${API}/items/${encodeURIComponent(id)}`);
      if (version === this.version) this.show(item);
    } catch (e) {
      if (version !== this.version) return;
      if (e instanceof ApiError && e.status === 404) this.set('missing', id); else this.refused(e);
    }
  }

  private show(item: InboxDetail) {
    const draft = this.drafts.get(item.id) || {note: '', answer: ''};
    this.set('draft', {...draft, noteError: '', answerError: ''});
    this.set('detail', detailView(item, new Date())); this.set('missing', '');
    const tab: InboxTab = item.status === 'waiting' ? 'waiting' : 'decided';
    if (tab !== this.get('tab') && !this.get('rows').some((r: any) => r.id === item.id)) { this.set('tab', tab); void this.loadList(); }
  }

  /** A failed read. After 401 or 403 no later beat would succeed. */
  private refused(e: unknown, quiet = false) {
    const status = e instanceof ApiError ? e.status : 0;
    if (status === 401 || status === 403) this.beat?.stop();
    if (status === 401) this.set('expired', true);
    if (status === 403) this.set('waiting', 0);
    if (!quiet || status === 401) this.set('error', (e as Error)?.message || 'The inbox could not be read.');
  }

  private go(id: string, replace = false) {
    (this.getOwnerComponent() as UIComponent).getRouter().navTo(id ? 'inboxItem' : 'inbox', id ? {id} : {}, replace);
  }

  onOpen(event: Event): void { this.go((event.getSource() as Control).getBindingContext()!.getProperty('id')); }
  onBack(): void { this.go(''); }
  onReload(): void { window.location.reload(); }
  onRefresh(): void { void this.loadList(); }
  onDismissError(): void { this.set('error', ''); }
  onDismissFormError(): void { this.set('formError', ''); }

  onTab(): void {
    this.set('rows', []); this.set('loaded', false);
    if (this.get('selected')) this.go('');
    void this.loadList();
  }

  onDraft(): void {
    const {note, answer} = this.get('draft'), id = this.get('detail/id');
    if (note || answer) this.drafts.set(id, {note, answer}); else this.drafts.delete(id);
    this.set('draft/noteError', ''); this.set('draft/answerError', '');
  }

  onApprove(): void { void this.decide('approve'); }
  onReject(): void { void this.decide('reject'); }
  onAnswer(): void { void this.decide('answer'); }

  private fieldError(field: 'note' | 'answer', text: string) {
    this.set(`draft/${field}Error`, text);
    (this.byId(field === 'note' ? 'note' : 'answer') as Control).focus();
  }

  private async decide(decision: Decision) {
    if (this.get('sending')) return;
    const draft = this.get('draft'), {id, input} = this.get('detail');
    const answerError = decision === 'answer' ? checkAnswer(draft.answer) : '', noteError = checkNote(draft.note);
    this.set('draft/answerError', answerError); this.set('draft/noteError', noteError);
    if (answerError || noteError) { this.fieldError(answerError ? 'answer' : 'note', answerError || noteError); return; }
    this.set('sending', decision); this.set('formError', '');
    const before = this.get('rows').map((r: any) => r.id), version = this.version;
    try {
      const item = await request<InboxDetail>(`${API}/items/${encodeURIComponent(id)}/decision`, 'POST', decisionBody(decision, draft));
      this.drafts.delete(id);
      toast.success(done(decision, input));
      await this.loadList();
      // The reader may have opened something else meanwhile.
      if (version !== this.version || !this.active) return;
      const next = this.narrow.matches || this.get('tab') !== 'waiting' ? '' : nextSelection(before, id, this.get('rows').map((r: any) => r.id));
      if (this.get('tab') === 'waiting') { this.focusNext = true; this.go(next, true); } else this.show(item);
    } catch (e) {
      if (version !== this.version) { if (e instanceof Error) toast.error(e.message); return; }
      await this.decisionRefused(e, id);
    } finally { this.set('sending', ''); }
  }

  private async decisionRefused(e: unknown, id: string) {
    if (!(e instanceof ApiError)) { this.set('formError', 'The decision could not be sent. Check your connection, then look at the item again.'); return; }
    const {to, text} = failure(e.status, e.message);
    if (to === 'note' || to === 'answer') this.fieldError(to, text);
    else if (to === 'form') this.set('formError', text);
    else if (to === 'session') this.refused(e);
    else { await Promise.all([this.loadList(), this.loadDetail(id)]); this.set('formError', text); }
  }

  /**
   * The buttons that had the focus are gone with the decided item: it goes to
   * the item that is shown now, or to the first control of the list. Called
   * once the address was followed; the list is drawn a moment later.
   */
  private focusList() {
    setTimeout(() => {
      const rows = (this.byId('rows') as any).getContent() as Control[];
      const row = rows.find(r => r.getBindingContext()!.getProperty('id') === this.get('selected')) || rows[0];
      // cq-item does not hand the focus to its button (COMPONENT_AUDIT.md, gaps in Cinque).
      const target = row?.getDomRef()?.shadowRoot?.querySelector('button');
      if (target) target.focus(); else (this.byId('refresh') as Control).focus();
    }, 100);
  }
}
