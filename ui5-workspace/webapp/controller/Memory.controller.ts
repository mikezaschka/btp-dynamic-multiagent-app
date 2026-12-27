import Controller from 'sap/ui/core/mvc/Controller';
import JSONModel from 'sap/ui/model/json/JSONModel';
import UIComponent from 'sap/ui/core/UIComponent';
import Event from 'sap/ui/base/Event';
import Control from 'sap/ui/core/Control';
import { toast } from '@cinque/ui/dist/toast';
import { ApiError, request } from '../service/Api';
import { when } from '../model/inbox';
import { checkContent, checkTitle, failure, lengthText, scopeTitle, scopeView, total, writtenBy, type Memory as Notes, type Note } from '../model/memory';

const API = '/chat/api/my/memory';
const NO_NOTE = {open: false, id: '', scope: '', where: '', about: '', title: '', content: '', titleError: '', contentError: '', length: '', error: '', loading: false, busy: false};

/**
 * What the agents remember about the reader. The notes are the reader's alone:
 * the server answers nobody else's. This controller holds the part of the
 * model under /memory; the address says which note is open.
 *
 * @namespace agent.workspace.controller
 */
export default class Memory extends Controller {
  private data?: Notes;
  private active = false;
  private version = 0;
  private noteVersion = 0;
  private saved = {title: '', content: ''};
  private action?: () => Promise<void> | void;
  /** An agent may have saved something meanwhile. */
  private back = () => { if (this.active && !document.hidden && !this.get('note/open')) void this.load(); };

  private model(): JSONModel { return this.getOwnerComponent()!.getModel() as JSONModel; }
  private get(path: string): any { return this.model().getProperty(`/memory/${path}`); }
  private set(path: string, value: any) { this.model().setProperty(`/memory/${path}`, value); }
  private go(note = '', replace = false) { (this.getOwnerComponent() as UIComponent).getRouter().navTo(note ? 'memoryNote' : 'memory', note ? {note} : {}, replace); }
  private text(e: unknown, own: string): string { return e instanceof ApiError && e.status < 500 ? e.message : own; }

  onInit(): void { window.addEventListener('focus', this.back); document.addEventListener('visibilitychange', this.back); }
  onExit(): void { window.removeEventListener('focus', this.back); document.removeEventListener('visibilitychange', this.back); }

  async open(note: string): Promise<void> {
    const entered = !this.active;
    this.active = true; this.set('missing', false);
    if (this.get('note/id') !== note) this.closeNote();
    if (entered || !this.data) await this.load();
    if (note && this.active) await this.readNote(note);
  }
  leave(): void { this.active = false; this.closeNote(); this.set('ask/open', false); this.action = undefined; }

  private async load() {
    const version = ++this.version;
    try {
      const data = await request<Notes>(API);
      if (version !== this.version) return;
      this.data = data;
      this.set('enabled', data.enabled); this.set('some', total(data) > 0); this.set('scopes', data.scopes.map(s => scopeView(s, data.limits)));
      this.set('loaded', true); this.set('error', '');
    } catch (e) { if (version === this.version) this.refused(e, 'Your memory could not be loaded.'); }
  }
  private refused(e: unknown, own: string) {
    if (e instanceof ApiError && e.status === 401) this.set('expired', true);
    this.set('error', this.text(e, own));
  }
  onRetry(): void { if (this.get('expired')) window.location.reload(); else void this.load(); }

  async onSwitch(event: Event): Promise<void> {
    const on = (event.getSource() as any).getChecked();
    this.set('enabled', on); this.set('switching', true);
    try { this.set('enabled', (await request(`${API}/settings`, 'PUT', {enabled: on})).enabled); this.set('error', ''); }
    catch (e) { this.set('enabled', !on); this.refused(e, 'The setting could not be changed. Try again.'); }
    finally { this.set('switching', false); }
  }

  // ---------------------------------------------------------------- one note

  onOpenNote(event: Event): void { this.go((event.getSource() as Control).getBindingContext()!.getProperty('id')); }
  onNew(event: Event): void {
    const s = (event.getSource() as Control).getBindingContext()!.getObject() as any;
    this.show({...NO_NOTE, open: true, scope: s.scope, where: s.title, about: s.about});
  }
  private show(note: typeof NO_NOTE) {
    this.saved = {title: note.title, content: note.content};
    this.set('note', {...note, length: lengthText(note.content, this.data!.limits.content)});
  }
  private closeNote() { this.noteVersion++; this.set('note', {...NO_NOTE}); }

  private async readNote(id: string) {
    const version = ++this.noteVersion;
    if (!this.data) return;
    this.show({...NO_NOTE, open: true, id, loading: true});
    try {
      const note = await request<Note>(`${API}/notes/${encodeURIComponent(id)}`);
      if (version !== this.noteVersion) return;
      const s = this.data.scopes.find(x => x.scope === note.scope);
      this.show({...NO_NOTE, open: true, id, scope: note.scope, title: note.title, content: note.content, where: s ? scopeTitle(s) : '',
        about: [writtenBy(note.updated_by), when(note.updated_at, new Date())].filter(Boolean).join(' · ')});
    } catch (e) {
      if (version !== this.noteVersion) return;
      this.closeNote(); this.go('', true);
      // Deleted since its link was made: the page says so once the address is followed.
      setTimeout(() => { if (e instanceof ApiError && e.status === 404) { this.set('missing', true); void this.load(); } else this.refused(e, 'The note could not be loaded.'); }, 0);
    }
  }

  onNoteInput(): void {
    this.set('note/titleError', ''); this.set('note/contentError', ''); this.set('note/error', '');
    this.set('note/length', lengthText(this.get('note/content') || '', this.data!.limits.content));
  }
  private changed(): boolean { const {title, content} = this.get('note'); return title !== this.saved.title || content !== this.saved.content; }

  /** Closed by the reader. The dialog cannot refuse it, so with something unsaved it opens again under the question. */
  onNoteClose(): void {
    if (!this.changed() && !this.get('note/busy')) { this.dismiss(); return; }
    this.set('note/open', true);
    if (!this.get('note/busy')) this.ask('Discard changes?', 'What you wrote is not saved.', 'Discard', () => this.dismiss());
  }
  onNoteCancel(): void { this.set('note/open', false); this.onNoteClose(); }
  private dismiss() { const was = this.get('note/id'); this.closeNote(); if (was) this.go('', true); }

  async onNoteSave(): Promise<void> {
    const note = this.get('note'), limits = this.data!.limits;
    if (note.busy || note.loading) return;
    const titleError = checkTitle(note.title, limits.title), contentError = checkContent(note.content, limits.content);
    this.set('note/titleError', titleError); this.set('note/contentError', contentError); this.set('note/error', '');
    if (titleError || contentError) { (this.byId(titleError ? 'noteTitle' : 'noteContent') as Control).focus(); return; }
    this.set('note/busy', true);
    const body = {title: note.title, content: note.content};
    try {
      if (note.id) await request(`${API}/notes/${encodeURIComponent(note.id)}`, 'PUT', body);
      else await request(`${API}/notes`, 'POST', {scope: note.scope, ...body});
      toast.success(note.id ? 'Note saved.' : 'Note added.');
      this.dismiss(); await this.load();
    } catch (e) {
      const {to, text} = failure(e instanceof ApiError ? e.status : 0, this.text(e, 'The note could not be saved. Try again.'));
      this.set(to === 'form' ? 'note/error' : `note/${to}Error`, text); this.set('note/busy', false);
    }
  }

  onNoteDelete(): void {
    const {id} = this.get('note'), title = this.saved.title;
    this.ask('Delete this note?', `“${title}” is deleted. Agents no longer get it.`, 'Delete', async () => {
      this.set('note/busy', true);
      try { await request(`${API}/notes/${encodeURIComponent(id)}`, 'DELETE'); toast('Note deleted.'); this.dismiss(); await this.load(); }
      catch (e) { this.set('note/busy', false); this.set('note/error', this.text(e, 'The note could not be deleted. Try again.')); }
    });
  }

  // ---------------------------------------------------------------- many notes

  onForgetScope(event: Event): void {
    const s = (event.getSource() as Control).getBindingContext()!.getObject() as any;
    this.ask('Delete these notes?', `Every note of “${s.title}” is deleted. This cannot be undone.`, 'Delete', () => this.forget(`?scope=${encodeURIComponent(s.scope)}`));
  }
  onForgetAll(): void {
    this.ask('Forget everything?', 'Every note is deleted: those about you and those of each agent. This cannot be undone.', 'Forget everything', () => this.forget(''));
  }
  private async forget(query: string) {
    let failed: unknown;
    try { await request(API + query, 'DELETE'); toast(query ? 'The notes are deleted.' : 'Every note is deleted.'); } catch (e) { failed = e; }
    await this.load();
    if (failed) this.refused(failed, 'The notes could not be deleted. Try again.');
  }

  private ask(title: string, text: string, label: string, action: () => Promise<void> | void) { this.action = action; this.set('ask', {open: true, title, text, label}); }
  onAskClose(): void { this.action = undefined; this.set('ask/open', false); }
  onAskOk(): void { const action = this.action; this.onAskClose(); void action?.(); }
}
