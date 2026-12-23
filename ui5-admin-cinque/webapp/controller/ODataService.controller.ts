import type Event from 'sap/ui/base/Event';
import SourcePage, { type Ask, type Said } from './SourcePage';
import type { Host } from './Part';
import EntityPart from './EntityPart';
import OperationPart from './OperationPart';
import ImportPart from './ImportPart';
import { save } from '../model/file';
import { OPS, pendingNote, saveQuestion } from '../model/openings';
import odataCatalog from '../shared/model/odataCatalog';
import { AdminError } from '../shared/service/AdminService';
import type { ODataService as Service, ODataServiceInput, ODataTestResult } from '../shared/service/types';

const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** @namespace agent.console.controller */
export default class ODataService extends SourcePage<Service, ODataServiceInput> {
  private readonly host: Host = {get: path => this.get(path), set: (path, value) => this.set(path, value), refresh: () => this.model().refresh(true), text: (key, args) => this.text(key, args), ask: question => this.ask(question)};
  entity = new EntityPart(this.host, '/entity');
  operation = new OperationPart(this.host, '/operation');
  importer = new ImportPart(this.host, '/import');
  private uncallable: Record<string, string> = {};

  onInit(): void { this.open('odataServices', 'odataService', {sets: [], setsShown: [], setQuery: '', operations: [], pending: '', readAt: null, entity: {open: false}, operation: {open: false}, import: {open: false}}); }

  onMore(event: Event): void {
    if (this.value(event) !== 'file') return super.onMore(event);
    save(`${this.get('/id')}.json`, odataCatalog.payloadOf(this.get('/stored')));
  }

  protected one(name: string): Promise<Service> { return this.service().getODataService(name); }
  protected empty(): ODataServiceInput { return odataCatalog.emptyService(); }
  protected formOf(service: Service): ODataServiceInput { return odataCatalog.payloadOf(service); }
  protected drop(name: string) { return this.service().deleteODataService(name); }
  protected send(form: ODataServiceInput, stamp: string | null, fresh: boolean): Promise<Service> {
    const body = odataCatalog.payloadOf(form);
    return fresh ? this.service().createODataService(body) : this.service().updateODataService(form.name, {...body, expected_updated_at: stamp});
  }
  protected question(stored: ODataServiceInput, form: ODataServiceInput, users: Service['used_by']): Ask | undefined { return saveQuestion(stored, form, users, this.get('/fresh'), this.text); }
  protected problems(form: ODataServiceInput) { return odataCatalog.validate(form); }
  /** A position means nothing to a reader: the server's text says which entity set it is about. */
  protected unplaced(detail: string): string {
    const {lead, byLoc, more} = odataCatalog.serverRefusal(detail), sets = (this.get('/form') as ODataServiceInput).definition.entity_sets;
    return [lead, ...odataCatalog.refusalLines(byLoc, sets.map(e => ({name: e.name, title: odataCatalog.titleOf(e)}))), more].filter(Boolean).join('\n');
  }
  protected shown(service?: Service): void { this.uncallable = odataCatalog.uncallableByName(service?.uncallable_operations); this.set('/setQuery', ''); this.edited(); }
  protected edited(): void {
    const form = this.get('/form') as ODataServiceInput, stored = this.get('/stored') as ODataServiceInput;
    if (form.kind === 'generic' && form.odata_version !== 'v2') this.set('/form/odata_version', 'v2');
    this.set('/sets', form.definition.entity_sets.map((e, index) => {
      const {selected, total} = odataCatalog.fieldCount(e), ops = e.operations || [];
      return {index, name: e.name, title: odataCatalog.titleOf(e), detail: [e.name === odataCatalog.titleOf(e) ? '' : e.name, `${selected} of ${many(total, 'field')} readable`, e.description ? '' : 'no description yet'].filter(Boolean).join(', '), off: !ops.length,
        ops: odataCatalog.ENTITY_OPS.filter(op => ops.includes(op)).map(op => ({text: this.text(OPS[op]), variant: odataCatalog.WRITE_OPS.includes(op as never) ? 'critical' : 'secondary'}))};
    }));
    this.find();
    this.set('/operations', odataCatalog.operationRows(form.definition, this.uncallable, stored.definition, form.kind).map(r => ({...r, why: r.uncallable ? this.text(r.uncallable) : '', detail: [r.technical, r.boundTo && `on ${r.boundTo}`, r.parameters].filter(Boolean).join(', ')})));
    this.set('/readAt', form.metadata_fetched_at || null);
    this.set('/pending', pendingNote(this.get('/fresh') ? this.empty() : stored, form, this.get('/users'), this.get('/fresh'), this.text));
  }
  private find(): void {
    const q = String(this.get('/setQuery')).trim().toLowerCase();
    this.set('/setsShown', (this.get('/sets') as {name: string; title: string}[]).filter(s => !q || `${s.name} ${s.title}`.toLowerCase().includes(q)));
  }
  onFindSet(): void { setTimeout(() => this.find()); }

  /** Puts a definition in the form; a dialog never changes it in place. */
  private define(definition: ODataServiceInput['definition'], fetched?: string): void {
    this.set('/form/definition', definition); if (fetched) this.set('/form/metadata_fetched_at', fetched);
    this.onEdit();
  }
  private edit(index: number, added = false): void {
    const form = this.get('/form') as ODataServiceInput, {definition} = form, set = added ? odataCatalog.emptyEntitySet(odataCatalog.newEntitySetName(definition.entity_sets.map(e => e.name))) : definition.entity_sets[index];
    this.entity.start(set, definition, form.odata_version, added, next => {
      const sets = [...definition.entity_sets]; if (added) sets.push(next!); else if (next) sets[index] = next; else sets.splice(index, 1);
      this.define({...definition, entity_sets: sets});
    });
  }
  onSet(event: Event): void { this.edit(this.row(event).index); }
  onAddSet(): void { this.edit(-1, true); }
  onOperation(event: Event): void {
    const {index, why} = this.row(event), {definition, kind} = this.get('/form') as ODataServiceInput;
    this.operation.start(definition.operations[index], definition, kind, why, next => {
      const operations = [...definition.operations]; if (next) operations[index] = next; else operations.splice(index, 1);
      this.define({...definition, operations});
    });
  }
  /** Reads through the destination and path of the form, saved or not. */
  onImport(): void {
    const form = this.get('/form') as ODataServiceInput, {destination, service_path} = this.problems(form);
    if (destination || service_path) return this.refuse(Object.fromEntries(Object.entries({destination, service_path}).filter(([, key]) => key).map(([field, key]) => [field, this.text(key!)])), this.text('odataImportFormIncomplete'));
    this.set('/errors', {}); this.set('/error', '');
    void this.importer.start(form.definition, `${form.destination}, ${form.service_path}. ${this.text(form.user_context ? 'odataImportAsUser' : 'odataImportAsTechnical')}`,
      () => this.service().readODataMetadata({destination: form.destination, service_path: form.service_path, odata_version: form.odata_version, user_context: form.user_context, ...(this.get('/id') ? {service: this.get('/id')} : {})}),
      (definition, fetched) => this.define(definition, fetched));
  }

  protected async call(name: string): Promise<Said> {
    try {
      const r = await this.service().testODataService(name), warnings = (r.warnings || []).map(w => w.message || w.code);
      return {variant: !r.ok ? 'destructive' : warnings.length ? 'critical' : 'positive', text: [this.went(r), ...warnings].join('\n')};
    } catch (e) {
      if (!(e instanceof AdminError)) throw e;
      if (e.status === 404) this.set('/stale', 'deleted');
      const text = e.code === 'user_token_required' ? this.text('odataTestNoUser') : e.code === 'busy' ? this.text('odataTestBusy') : e.detail ? this.text('odataTestNotMade', [e.detail]) : '';
      if (!text || e.status === 401) throw e;
      return {variant: e.code === 'busy' ? 'critical' : 'destructive', text};
    }
  }
  private went(r: ODataTestResult): string {
    const as = this.text({user: 'odataTestAsUser', technical: 'odataTestAsTechnical', unknown: 'odataTestAsUnknown'}[r.identity] || 'odataTestAsUnknown'), status = r.status ?? '', said = r.message || r.code || '';
    if (r.ok) return r.read === 'metadata' ? this.text('odataTestOkMetadata', [status, r.destination, r.duration_ms, as]) : r.rows === 1 ? this.text('odataTestOkOne', [status, r.destination, r.duration_ms, r.target, as]) : this.text('odataTestOk', [status, r.destination, r.duration_ms, r.rows, r.target, as]);
    if (r.code === 'proxy_refused') return this.text('odataTestProxyRefused', [r.destination, as]);
    return status ? this.text('odataTestFailed', [status, r.destination, as, said]) : r.destination ? this.text('odataTestFailedNoStatus', [r.destination, said]) : this.text('odataTestFailedPlain', [said]);
  }
}
