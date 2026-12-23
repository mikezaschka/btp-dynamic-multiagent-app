import Part from './Part';
import odataCatalog from '../shared/model/odataCatalog';
import type { ODataDefinition, ODataOperation } from '../shared/service/types';

const KINDS: Record<string, string> = {function_import: 'odataKindFunctionImport', action: 'odataKindAction', function: 'odataKindFunction'};

/** One operation: what it is called, whether agents may call it, and whether a call counts as a change. */
export default class OperationPart extends Part {
  protected get leaving(): string { return this.host.text('odataOperationDiscard'); }
  private source!: ODataOperation;
  private kind: unknown;
  private done!: (operation?: ODataOperation) => void;

  start(operation: ODataOperation, definition: ODataDefinition, kind: unknown, uncallable: string, done: (operation?: ODataOperation) => void): void {
    this.source = operation; this.kind = kind; this.done = done;
    const text = this.host.text, set = (name: string) => { const e = definition.entity_sets.find(x => x.name === name); return e ? odataCatalog.titleOf(e) : name; }, {returns, bound_to: bound} = operation;
    const fixed = odataCatalog.readByKind(operation, kind);
    this.host.set(this.at, {
      open: false, heading: odataCatalog.operationTitle(operation), title: operation.title || '', description: operation.description || '', enabled: operation.enabled, changes: fixed ? false : operation.http_method !== 'GET' || operation.changes_data,
      free: !fixed && operation.http_method === 'GET', why: fixed ? text('odataChangesDataGeneric') : operation.http_method !== 'GET' ? text('odataChangesDataPost') : 'Then a call needs “Allow writes” on the agent, and is recorded.', uncallable, errors: {},
      facts: [
        {label: text('odataEntityName'), value: operation.name}, {label: text('odataOperationKind'), value: `${text(KINDS[operation.kind] || 'odataReturnsUnknown')}, ${operation.http_method}`},
        {label: text('odataColBoundTo'), value: bound ? text('odataBoundToSet', [set(bound), bound]) : text('odataUnbound')},
        {label: text('odataColParameters'), value: (operation.parameters || []).map(p => text(p.required === false ? 'odataParameterOptional' : 'odataParameterRequired', [p.name, p.type || 'Edm.String'])).join(', ') || text('odataNoParameters')},
        {label: text('odataOperationReturns'), value: returns?.entity_set ? text(returns.collection ? 'odataReturnsMany' : 'odataReturnsOne', [set(returns.entity_set), returns.entity_set]) : text('odataReturnsUnknown')}
      ]
    });
    this.begin();
  }
  protected now(): object { const {title, description, enabled, changes} = this.host.get(this.at); return {title, description, enabled, changes}; }

  onEdit = (): void => { setTimeout(() => this.set('/errors', {})); };
  /** A call that is said to only read is not recorded and needs no permission: that is asked about at once. */
  onChanges = (): void => {
    setTimeout(() => {
      if (this.get('/changes')) return;
      this.set('/changes', true); const text = this.host.text;
      this.host.ask({title: text('odataChangesDataOffTitle', [this.get('/heading')]), message: text('odataChangesDataOffConfirm'), action: text('odataChangesDataOffAction'), go: () => this.set('/changes', false)});
    });
  };
  onApply = (): void => {
    const {title, description, enabled, changes} = this.host.get(this.at), problems = odataCatalog.operationTextProblems(title, description), errors = Object.fromEntries(Object.entries(problems).map(([key, p]) => [key, this.host.text(p as string)]));
    this.set('/errors', errors); if (Object.keys(errors).length) return;
    // What is not free to choose stays as it is stored.
    const same = !this.touched; this.end(); this.done(same ? this.source : {...this.source, title, description, enabled, changes_data: odataCatalog.readByKind(this.source, this.kind) || this.source.http_method !== 'GET' ? this.source.changes_data : changes});
  };
  onRemove = (): void => {
    const text = this.host.text;
    this.host.ask({title: text('odataRemoveOperationTitle'), message: text('odataRemoveOperationConfirm', [odataCatalog.operationTitle(this.source), this.source.name]), action: text('odataRemove'), destructive: true, go: () => { this.end(); this.done(); }});
  };
}
