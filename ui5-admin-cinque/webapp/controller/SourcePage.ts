import type Event from 'sap/ui/base/Event';
import Base from './Base';
import odataDestinations, { type DestinationsState } from '../shared/model/odataDestinations';
import odataCatalog from '../shared/model/odataCatalog';
import { AdminError } from '../shared/service/AdminService';
import type { ReloadOutcome } from '../shared/service/types';

/** The address of an entry that is not created yet: no name can look like it. */
export const NEW = '~new';
/** In place of the entry a new one is copied from: it was read from a file. */
export const FILE = '~file';

export interface Form { name: string; title: string; destination: string; user_context: boolean; enabled: boolean }
interface UsedBy { agent_id: number; agent: string; enabled: boolean; expose_api: boolean; api_slug: string | null; allow_write?: boolean }
export interface Stored { name: string; updated_at: string | null; used_by: UsedBy[] }
export interface Said { variant: 'positive' | 'critical' | 'destructive' | 'information'; text: string }
export interface Ask { title: string; message: string }

/**
 * A registered data source: an OData service or an analytical query. Both have
 * a name that stays, a destination and somebody they read as; both are saved
 * over the version that was opened, and both say how a test call went.
 *
 * @namespace agent.console.controller
 */
export default abstract class SourcePage<R extends Stored, F extends Form> extends Base {
  private list = '';
  private entry = '';
  private destinations: DestinationsState = 'loading';

  /** One entry as it is stored. */
  protected abstract one(name: string): Promise<R>;
  protected abstract empty(): F;
  protected abstract formOf(record: R): F;
  /** What is wrong with a field, as keys of texts. */
  protected abstract problems(form: F): Record<string, string | undefined>;
  /** What has to be agreed to before `form` is saved over `stored`. */
  protected abstract question(stored: F, form: F, users: UsedBy[]): Ask | undefined;
  protected abstract send(form: F, stamp: string | null, fresh: boolean): Promise<R & ReloadOutcome>;
  protected abstract drop(name: string): Promise<ReloadOutcome>;
  protected abstract call(name: string): Promise<Said>;
  /** Called after a form was put on the page; `record` is missing for a new one. */
  protected abstract shown(record?: R): void;
  /** Called after every change of the form. */
  protected edited(): void { /* A page that shows what follows from the form. */ }
  /** Texts about an answer that names no field. */
  protected unplaced(detail: string): string { return detail; }

  protected open(list: string, entry: string, more: object = {}): void {
    this.list = list; this.entry = entry;
    this.start({fresh: false, ready: false, id: '', title: '', notice: '', stamp: null, stale: '', as: 'technical', form: this.empty(), stored: this.empty(), errors: {}, users: [], userNote: '',
      test: null, busy: '', dest: {open: false, choices: [], hint: '', notice: '', state: 'None'}, ...more});
    this.onRoute([entry, list], args => { if (args.id) void this.read(args.id, args['?query']?.from); else this.version++; });
  }

  protected read(id: string, from?: string): Promise<void> {
    const fresh = id === NEW, file = fresh && from === FILE, source = file ? undefined : fresh ? from : id, draft = file ? this.component().draft as F | undefined : undefined; this.component().draft = undefined;
    for (const [key, value] of Object.entries({fresh, ready: false, id: '', title: '', notice: '', stamp: null, stale: '', errors: {}, users: [], userNote: '', test: null})) this.set(`/${key}`, value);
    this.getView()!.getDomRef()?.scrollTo(0, 0);
    void this.readDestinations();
    return this.load(async current => {
      const record = source ? await this.one(source) : undefined;
      if (!current()) return;
      if (!fresh) return this.show(record!);
      const form = record ? {...this.formOf(record), name: ''} : draft || this.empty();
      if (draft) this.set('/notice', 'Read from the file, not saved yet. Look at what it lets agents do, then create it.');
      if (record) this.set('/notice', `A copy of ${record.name}, not saved yet. Give it a name of its own; no agent uses it.`);
      this.fill(form); this.shown(); this.set('/ready', true);
    });
  }
  protected show(record: R): void {
    this.set('/fresh', false); this.set('/id', record.name); this.set('/stamp', record.updated_at); this.set('/stale', ''); this.set('/notice', '');
    this.set('/users', [...record.used_by || []].sort((a, b) => a.agent.localeCompare(b.agent)));
    this.fill(this.formOf(record)); this.shown(record); this.set('/ready', true);
  }
  private fill(form: F): void {
    this.set('/title', form.title || form.name); this.set('/stored', JSON.parse(JSON.stringify(form))); this.set('/form', form); this.set('/as', form.user_context ? 'user' : 'technical');
    this.keep(form); this.judge();
  }

  /** The list is a help: a destination can be made later, and any name may be typed. */
  private async readDestinations(): Promise<void> {
    if (typeof this.destinations !== 'string') return;
    try { this.destinations = odataDestinations.read(await this.service().listODataDestinations()); } catch { this.destinations = 'unavailable'; }
    this.set('/dest/choices', odataDestinations.choices(this.destinations, this.said)); this.judge();
  }
  /** An analytical query has its own words where it is not about OData. */
  protected said = (key: string, args?: (string | number)[]): string => this.text(key, args);
  /** What there is to say about the destination and about who reads. */
  private judge(): void {
    const {destination, user_context} = this.get('/form') as F;
    const notice = odataDestinations.notice(this.destinations, destination, user_context);
    this.set('/dest/notice', odataDestinations.noticeText(notice, this.said, odataDestinations.listedAs(this.destinations, destination)));
    this.set('/dest/state', odataDestinations.noticeState(notice)); this.set('/dest/hint', odataDestinations.hint(this.destinations, this.said));
    const jobs = user_context ? odataCatalog.jobAgents(this.get('/users')) : [];
    this.set('/userNote', jobs.length ? `${jobs.join(', ')} can be started by a scheduler. Such a run has no signed-in user, so its calls here are refused.` : '');
  }

  onEdit(): void {
    setTimeout(() => {
      this.set('/form/user_context', this.get('/as') === 'user'); this.set('/test', null);
      this.judge(); this.edited(); this.compare(this.get('/form'));
    });
  }
  onDestinations(event: Event): void {
    this.set('/form/destination', event.getParameter('value' as never) || this.value(event)); this.set('/errors/destination', ''); this.set('/dest/open', false); this.onEdit();
  }

  protected refuse(errors: Record<string, string>, text = Object.values(errors)[0]): void {
    this.set('/errors', errors); this.set('/error', text);
    const field = Object.keys(errors).map(key => this.byId(key)?.getDomRef() as HTMLElement | undefined).find(Boolean);
    field?.scrollIntoView({block: 'center'}); field?.focus({preventScroll: true});
  }

  /** Reads the entry again first: a save goes over what is stored now, and names who uses it now. */
  async onSave(): Promise<void> {
    const form = this.get('/form') as F, fresh = this.get('/fresh') as boolean;
    const errors = Object.fromEntries(Object.entries(this.problems(form)).filter(([, key]) => key).map(([field, key]) => [field, this.text(key!)]));
    if (Object.keys(errors).length) return this.refuse(errors);
    this.set('/errors', {}); this.set('/error', '');
    let stored = this.empty(), users: UsedBy[] = [];
    if (!fresh) {
      this.set('/saving', true);
      try {
        const now = await this.one(this.get('/id'));
        if (now.name !== this.get('/id')) return;
        if (!now.updated_at || now.updated_at !== this.get('/stamp')) return this.set('/stale', 'changed');
        stored = this.formOf(now); users = now.used_by || [];
      } catch (e) { return e instanceof AdminError && e.status === 404 ? this.set('/stale', 'deleted') : this.report(e); }
      finally { this.set('/saving', false); }
    }
    const question = this.question(stored, form, users);
    if (question) this.ask({...question, action: fresh ? 'Create' : 'Save', go: () => void this.save(fresh)}); else await this.save(fresh);
  }
  private async save(fresh: boolean): Promise<void> {
    this.set('/saving', true);
    try {
      const saved = await this.send(this.get('/form'), this.get('/stamp'), fresh);
      this.outcome(`${saved.name} ${fresh ? 'created' : 'saved'}`, saved); this.show(saved); this.component().changed[this.list]?.();
      if (fresh) this.navTo(this.entry, {id: saved.name}, true);
    } catch (e) {
      this.report(e);
      if (!(e instanceof AdminError)) return;
      if (e.status === 409 && fresh) this.refuse({name: e.detail});
      else if (e.status === 409) this.set('/stale', 'changed');
      else if (e.status === 404 && !fresh) this.set('/stale', 'deleted');
      else if (e.status === 422) {
        const byField = odataCatalog.serverErrors(e.detail), here = Object.fromEntries(Object.entries(byField).filter(([field]) => this.byId(field)));
        if (Object.keys(here).length) this.refuse(here, Object.keys(here).length < Object.keys(byField).length ? this.unplaced(e.detail) : undefined);
        else this.set('/error', this.unplaced(e.detail));
      }
    } finally { this.set('/saving', false); }
  }

  /** Loads it as it is stored now; what was typed is lost, which the button says. */
  onReload(): void { this.component().discard(); this.set('/error', ''); void this.read(this.get('/id')); }
  onSaveAsNew(): void { this.set('/fresh', true); this.set('/stale', ''); this.set('/id', ''); this.set('/stamp', null); this.set('/users', []); this.set('/title', ''); this.component().app().setProperty('/dirty', true); this.edited(); }

  async onTest(): Promise<void> {
    const id = this.get('/id'); this.set('/busy', 'test'); this.set('/test', null);
    let said: Said;
    try { said = await this.call(id); } catch (e) { said = {variant: 'destructive', text: this.message(e)}; if (e instanceof AdminError && [401, 403].includes(e.status)) this.report(e); }
    if (id === this.get('/id')) this.set('/test', said);
    this.set('/busy', '');
  }
  onDismissTest(): void { this.set('/test', null); }

  onDiscard(): void {
    if (this.get('/fresh')) return this.onBack();
    this.ask({title: 'Discard changes?', message: 'It goes back to what was saved.', action: 'Discard', destructive: true,
      go: () => { this.set('/errors', {}); this.set('/error', ''); this.fill(JSON.parse(JSON.stringify(this.get('/stored')))); this.edited(); }});
  }
  onFull(): void { const app = this.component().app(); app.setProperty('/desk/full', !app.getProperty('/desk/full')); }
  onMore(event: Event): void {
    const id = this.get('/id'), users = this.get('/users') as UsedBy[];
    if (this.value(event) === 'copy') return this.navTo(this.entry, {id: NEW, '?query': {from: id}});
    this.ask({title: `Delete ${id}?`, message: users.length ? `These agents use it, and it cannot be deleted while they do: ${users.map(u => u.agent).join(', ')}.` : 'No agent uses it. This cannot be undone.', action: 'Delete', destructive: true, go: () => void this.remove(id)});
  }
  private async remove(id: string): Promise<void> {
    try { this.outcome(`${id} deleted`, await this.drop(id)); this.component().discard(); this.component().changed[this.list]?.(); this.navTo(this.list, {}, true); }
    catch (e) { this.report(e); }
  }
  onBack(): void { this.navTo(this.list); }
}
