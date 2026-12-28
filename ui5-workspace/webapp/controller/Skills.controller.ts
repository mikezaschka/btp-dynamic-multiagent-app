import Controller from 'sap/ui/core/mvc/Controller';
import JSONModel from 'sap/ui/model/json/JSONModel';
import Control from 'sap/ui/core/Control';
import { toast } from '@cinque/ui/dist/toast';
import { ApiError, request } from '../service/Api';
import { bodyOf, check, deleteText, failure, formOf, lengthText, usedBy, usedText, type Form, type Skill } from '../model/skills';

const API = '/chat/api/my/skills';
const NO_FORM = {open: false, id: '', name: '', description: '', content: '', used: '', length: '', nameError: '', descriptionError: '', contentError: '', error: '', busy: false};
type Known = {skills: Skill[]; agents: any[]};

/**
 * The form of one of the reader's own skills. It is opened from the list of
 * skills and from the form of an agent, so it stands beside both. This
 * controller holds the part of the model under /skills.
 *
 * @namespace agent.workspace.controller
 */
export default class Skills extends Controller {
  private known: Known = {skills: [], agents: []};
  private changed?: (saved?: Skill) => Promise<void> | void;
  private saved = '';
  private action?: () => Promise<void> | void;

  private model(): JSONModel { return this.getOwnerComponent()!.getModel() as JSONModel; }
  private get(path: string): any { return this.model().getProperty(`/skills/${path}`); }
  private set(path: string, value: any) { this.model().setProperty(`/skills/${path}`, value); }
  private text(e: unknown, own: string): string { return e instanceof ApiError && e.status < 500 ? e.message : own; }

  /** Without a skill: a new one. `changed` hears of what was saved, or of nothing after a deletion. */
  edit(skill: Skill | undefined, known: Known, changed: (saved?: Skill) => Promise<void> | void): void {
    const form = formOf(skill);
    this.known = known; this.changed = changed; this.saved = JSON.stringify(form);
    this.set('form', {...NO_FORM, ...form, id: skill?.id || '', used: skill ? usedText(usedBy(skill.name, known.agents)) : '', length: lengthText(form.content), open: true});
  }
  leave(): void { this.changed = undefined; if (this.get('form/open')) this.set('form', {...NO_FORM}); this.onAskClose(); }

  private form(): Form { const {name, description, content} = this.get('form'); return {name, description, content}; }
  onInput(): void {
    for (const field of ['nameError', 'descriptionError', 'contentError', 'error']) this.set(`form/${field}`, '');
    this.set('form/length', lengthText(this.get('form/content') || ''));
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
    if (this.get('form/busy')) return;
    const form = this.form(), id = this.get('form/id'), changed = this.changed;
    this.onInput();
    const errors = check(form, this.known.skills.filter(s => s.id !== id).map(s => s.name));
    for (const [field, text] of Object.entries(errors)) this.set(`form/${field}Error`, text);
    const first = Object.keys(errors)[0];
    if (first) { (this.byId(`form-${first}`) as Control).focus(); return; }
    this.set('form/busy', true);
    try {
      const saved = await request<Skill>(id ? `${API}/${encodeURIComponent(id)}` : API, id ? 'PUT' : 'POST', bodyOf(form));
      this.set('form/open', false); toast.success(id ? 'Skill saved.' : 'Skill added.');
      await changed?.(saved);
    } catch (e) {
      const {to, text} = failure(e instanceof ApiError ? e.status : 0, this.text(e, 'The skill could not be saved. Try again.'));
      this.set(to === 'form' ? 'form/error' : `form/${to}Error`, text);
      if (to !== 'form') (this.byId(`form-${to}`) as Control).focus();
    } finally { this.set('form/busy', false); }
  }

  onDelete(): void {
    const id = this.get('form/id'), skill = this.known.skills.find(s => s.id === id)!, changed = this.changed;
    this.ask('Delete this skill?', deleteText(skill.name, usedBy(skill.name, this.known.agents)), 'Delete', async () => {
      this.set('form/busy', true); this.set('form/error', '');
      try {
        // Gone already is as good as deleted.
        await request(`${API}/${encodeURIComponent(id)}`, 'DELETE').catch(e => { if (!(e instanceof ApiError && e.status === 404)) throw e; });
        this.set('form/open', false); toast('Skill deleted.');
        await changed?.();
      } catch (e) { this.set('form/error', this.text(e, 'The skill could not be deleted. Try again.')); }
      finally { this.set('form/busy', false); }
    });
  }

  private ask(title: string, text: string, label: string, action: () => Promise<void> | void) { this.action = action; this.set('ask', {open: true, title, text, label}); }
  onAskClose(): void { this.action = undefined; this.set('ask/open', false); }
  onAskOk(): void { const action = this.action; this.onAskClose(); void action?.(); }
}
