import type Event from 'sap/ui/base/Event';
import Part from './Part';
import { OPS } from '../model/openings';
import odataCatalog, { type ODataImportItem, type ODataImportPlan, type ODataImportStatus } from '../shared/model/odataCatalog';
import { AdminError } from '../shared/service/AdminService';
import type { ODataDefinition, ODataMetadataPreview } from '../shared/service/types';

type Row = ODataImportItem & {on: boolean; open: boolean; title: string; hint: string; note: string; state: string; variant: string};
const PAGE = 60;
const KINDS: Record<string, string> = {function_import: 'odataKindFunctionImport', action: 'odataKindAction', function: 'odataKindFunction'};
const DECLARED: Record<string, string> = {creatable: 'odataImportDeclCreatable', updatable: 'odataImportDeclUpdatable', deletable: 'odataImportDeclDeletable', filterable: 'odataImportDeclFilterable'};
const STATUS: Record<ODataImportStatus, [string, string]> = {new: ['odataImportNew', 'secondary'], changed: ['odataImportChanged', 'critical'], in_service: ['odataImportInService', 'outline'], removed: ['odataImportRemoved', 'destructive']};
const BLOCKED: Record<string, string> = {odataRemoveEntityBound: 'odataImportBlockedBound', odataRemoveEntityReturned: 'odataImportBlockedReturned'};
const ERRORS: Record<string, string> = {user_token_required: 'odataImportErrUser', proxy_refused: 'odataImportErrProxy', unreachable: 'odataImportErrUnreachable', redirect: 'odataImportErrRedirect', not_xml: 'odataImportErrNotXml', too_large: 'odataImportErrTooLarge', timeout: 'odataImportErrTimeout', busy: 'odataImportErrBusy', preview_failed: 'odataImportErrFailed'};
const SAID: Record<string, string> = {sap_error: 'odataImportErrSap', invalid_metadata: 'odataImportErrInvalid', invalid_path: 'odataImportErrPath', destination_error: 'odataImportErrDestinationSaid'};

/** What the $metadata of a service declares, to be taken over piece by piece. Nothing arrives switched on. */
export default class ImportPart extends Part {
  protected get leaving(): string { return this.host.text('odataImportDiscard', [this.chosen().length]); }
  private definition!: ODataDefinition;
  private preview?: ODataMetadataPreview;
  private plan?: ODataImportPlan;
  private limit = PAGE;
  private turn = 0;
  private done!: (definition: ODataDefinition, fetched: string) => void;

  async start(definition: ODataDefinition, where: string, read: () => Promise<ODataMetadataPreview>, done: (definition: ODataDefinition, fetched: string) => void): Promise<void> {
    const turn = ++this.turn; this.definition = definition; this.done = done; this.preview = this.plan = undefined; this.limit = PAGE;
    this.host.set(this.at, {open: false, reading: true, error: '', where, summary: '', notes: '', skipped: '', query: '', filter: 'all', shown: [], more: 0, removable: 0, selection: '', blocked: '', ready: false});
    this.begin();
    try { const preview = await read(); if (turn === this.turn && this.get('/open')) this.show(preview); }
    catch (e) { if (turn === this.turn) this.set('/error', this.reason(e)); }
    finally { if (turn === this.turn) this.set('/reading', false); }
  }
  protected now(): string[] { return this.chosen(); }
  private items(): Row[] { return (this.plan?.items || []) as Row[]; }
  private chosen(): string[] { return this.items().filter(r => r.on && r.selectable).map(r => r.id); }

  private reason(e: unknown): string {
    const text = this.host.text; if (!(e instanceof AdminError)) return text('odataImportErrPlain');
    const detail = (e.detail || '').trim();
    if (ERRORS[e.code]) return text(ERRORS[e.code]);
    if (SAID[e.code]) return detail ? text(SAID[e.code], [detail]) : text('odataImportErrPlain');
    return e.status === 404 ? text('odataImportErrGone') : detail ? text('odataImportErrOther', [detail]) : text('odataImportErrPlain');
  }
  private show(preview: ODataMetadataPreview): void {
    const text = this.host.text, plan = odataCatalog.importPlan(this.definition, preview), c = plan.counts, t = preview.totals ?? {entity_sets: c.entitySets, operations: c.operations, skipped: 0};
    this.preview = preview; this.plan = plan;
    const few = plan.items.filter(i => i.parent).length <= PAGE;
    for (const r of this.items()) Object.assign(r, {on: false, open: few && r.children > 0, title: this.title(r), hint: this.hint(r), note: this.note(r), state: r.children ? text('odataImportChangedCount', [r.children]) : text(STATUS[r.status][0]), variant: STATUS[r.status][1]});
    const skipped = preview.skipped || [], missing = Math.max(t.skipped || 0, skipped.length);
    this.set('/summary', text('odataImportFound', [c.entitySets, c.operations, c.isNew, c.changed, c.inService, c.removed]));
    this.set('/notes', [
      t.entity_sets > c.entitySets || t.operations > c.operations ? text('odataImportTruncated', [t.entity_sets, t.operations, c.entitySets, c.operations]) : preview.truncated ? text('odataImportTruncatedSets') : '',
      plan.removalsKnown ? '' : text('odataImportRemovalsUnknown'), ...(preview.warnings || []).map(w => w.code === 'metadata_incomplete' ? text('odataImportWarnIncomplete') : w.message || w.code)
    ].filter(Boolean).join('\n'));
    this.set('/skipped', missing ? [text('odataImportSkipped', [missing]), ...skipped.slice(0, 20).map(s => { const kind = text(`odataImportSkipped_${s.kind}`); return s.entity_set && s.kind !== 'entity_set' ? text('odataImportSkippedIn', [kind, s.position, s.entity_set, s.reason]) : text('odataImportSkippedAt', [s.entity_set ? `${kind} ${s.entity_set}` : kind, s.position, s.reason]); }), missing > Math.min(20, skipped.length) ? text('odataImportSkippedMore', [missing - Math.min(20, skipped.length)]) : ''].filter(Boolean).join('\n') : '');
    this.set('/removable', this.items().filter(r => r.status === 'removed' && r.selectable).length);
    this.list(); this.count();
  }
  private title(r: ODataImportItem): string {
    const text = this.host.text;
    return r.kind === 'labels' ? text('odataImportLabels', [r.count]) : r.kind === 'key_change' ? text('odataImportKeyRow') : r.kind === 'entity_type_change' ? text('odataImportEntityTypeRow') : r.name;
  }
  private hint(r: ODataImportItem): string {
    const text = this.host.text, none = text('odataImportNone'), change = [r.was || none, r.now || none];
    const declared = r.declared.length ? text('odataImportDeclared', [r.declared.map(d => text(DECLARED[d] || d)).join(', ')]) : '';
    const parts = {
      entity_set: () => [r.label, r.truncated && r.fieldsTotal > r.fields ? text('odataImportFieldsOf', [r.fields, r.fieldsTotal]) : text('odataImportFields', [r.fields]), r.navigations ? text('odataImportNavigations', [r.navigations]) : '', declared],
      operation: () => [r.label, text(KINDS[r.operationKind] || 'odataReturnsUnknown'), r.method, text('odataImportParameters', [r.parameters]), r.boundTo ? text('odataImportBound', [r.boundTo]) : ''],
      field: () => [r.label, r.type, declared], type_change: () => [r.label, text('odataImportTypeChange', change)], key_change: () => [text('odataImportKeyChange', change)], entity_type_change: () => [text('odataImportEntityTypeChange', change)], labels: () => [text('odataImportLabelsHint')]
    } as Record<string, () => string[]>;
    return parts[r.kind.replace('removed_', '')]().filter(Boolean).join(', ');
  }
  /** What is lost or missing with a row. */
  private note(r: ODataImportItem): string {
    const text = this.host.text, set = r.kind === 'removed_entity_set', field = r.kind === 'removed_field', operation = r.kind === 'removed_operation';
    return [
      r.skippedReason && text('odataImportLeftOut', [r.skippedReason]), r.kind === 'entity_set' && r.truncated && text('odataImportSetCut', [r.fields, r.fieldsTotal]), r.needs && text('odataImportNeedsSetRow', [r.needs]),
      set && text('odataImportRemovedSet'), set && r.lostOperations.length && text('odataImportLostOperations', [r.lostOperations.map(op => text(OPS[op])).join(', ')]), set && (r.lostReadable || r.lostWritable) && text('odataImportLostFields', [r.lostReadable, r.lostWritable]),
      ...r.blockers.map(b => text(BLOCKED[b.key], [r.label || r.name, r.name, b.operations.join(', ')])),
      field && text('odataImportRemovedField'), field && r.lostReadable && text('odataImportLostFieldRead'), field && r.lostWritable && text('odataImportLostFieldWrite'), field && r.lostKey && text('odataImportLostFieldKey'),
      operation && text('odataImportRemovedOperation'), operation && r.lostEnabled && text('odataImportLostEnabled')
    ].filter(Boolean).join(' ');
  }

  private list(): void {
    const open = Object.fromEntries(this.items().filter(r => r.open).map(r => [r.id, true])), rows = odataCatalog.importRows(this.items(), this.get('/query'), this.get('/filter'), open);
    this.set('/shown', rows.slice(0, this.limit)); this.set('/more', Math.max(0, rows.length - this.limit));
  }
  private count(): void {
    const text = this.host.text, s = odataCatalog.importSummary(this.definition, this.preview!, this.chosen());
    this.set('/selection', !s.total ? text('odataImportNothing') : s.change || s.remove ? text('odataImportSelection', [s.add, s.change, s.remove]) : `Add ${s.add} ${s.add === 1 ? 'item' : 'items'}`);
    this.set('/blocked', s.blocked.map(b => text(BLOCKED[b.key] || b.key, b.args)).join('\n')); this.set('/ready', s.total > 0 && !s.blocked.length);
  }
  onTick = (): void => { setTimeout(() => this.count()); };
  onFind = (): void => { setTimeout(() => { this.limit = PAGE; this.list(); }); };
  onMore = (): void => { this.limit += PAGE; this.list(); };
  onToggle = (event: Event): void => { const r = this.row(event); r.open = !r.open; this.list(); this.host.refresh(); };
  onNew = (): void => { for (const r of this.items()) if (r.status === 'new' && r.selectable && !r.parent) r.on = true; this.host.refresh(); this.count(); };
  onRemoved = (): void => { for (const r of this.items()) if (r.status === 'removed' && r.selectable) r.on = true; this.host.refresh(); this.count(); };
  onApply = (): void => { const merged = odataCatalog.mergeImport(this.definition, this.preview!, this.chosen()); this.end(); this.done(merged, this.preview!.fetched_at); };
}
