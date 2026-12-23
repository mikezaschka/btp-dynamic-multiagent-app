import odataCatalog, { type ODataNewOperation, type ODataPending } from '../shared/model/odataCatalog';
import type { ODataServiceInput, ODataUsedBy } from '../shared/service/types';

/**
 * What saving a service opens for agents, in words: writes, calls that count
 * as reading from then on, and another identity or address. The rules are in
 * `odataCatalog`; the footer names a few, the question before a save all.
 */
export type Text = (key: string, args?: (string | number)[]) => string;
export const OPS = {list: 'odataOpList', get: 'odataOpGet', create: 'odataOpCreate', update: 'odataOpUpdate', delete: 'odataOpDelete'} as const;
const FEW = 3;

const cut = (entries: string[], cap: number, text: Text) => entries.length <= cap ? entries.join('; ') : text('odataWriteMore', [entries.slice(0, cap).join('; '), entries.length - cap]);
const names = (list: string[], cap: number, text: Text) => list.length <= cap ? list.join(', ') : text('odataWriteFieldsMore', [list.slice(0, cap).join(', '), list.length - cap]);
const operations = (list: readonly ODataNewOperation[], text: Text, cap = Infinity) => cut(list.map(o => text('odataWriteOperationItem', [o.title, o.name])), cap, text);
const writes = (p: ODataPending, text: Text, cap = Infinity) => cut([
  ...p.entitySets.map(w => text('odataWriteItem', [w.operations.map(op => text(OPS[op])).join(', '), w.title, w.name])),
  ...p.operations.map(o => text('odataWriteOperationItem', [o.title, o.name])),
  ...p.fields.map(w => text(w.fields.length === 1 ? 'odataWriteFieldOne' : 'odataWriteFieldMany', [names(w.fields, cap, text), w.title, w.name]))
], cap, text);

function opened(stored: ODataServiceInput, form: ODataServiceInput, fresh: boolean) {
  const kinds = {stored: stored.kind, current: form.kind}, on = !fresh && stored.enabled === false && form.enabled !== false;
  const pending = odataCatalog.pendingWrites(stored.definition, form.definition, on, kinds), reads = odataCatalog.pendingReads(stored.definition, form.definition, kinds);
  const generic = odataCatalog.enabledReadsByKind(stored.definition, form.definition, kinds);
  return {on, pending, count: odataCatalog.pendingCount(pending), reads, generic, marked: odataCatalog.operationsMinus(reads, generic)};
}
/** Whom a call that counts as reading newly reaches. */
function reached(users: readonly ODataUsedBy[], text: Text, cap = Infinity): string {
  if (!users.length) return text('odataReadAgentsNone');
  const {others} = odataCatalog.writers(users);
  return others.length ? text('odataReadAgentsWithout', [names(others, cap, text)]) : text('odataReadAgentsAllAllowed');
}

/** The note over the footer while something is ticked that a save opens. */
export function pendingNote(stored: ODataServiceInput, form: ODataServiceInput, users: readonly ODataUsedBy[], fresh: boolean, text: Text): string {
  const o = opened(stored, form, fresh);
  return [
    o.count ? text('odataPendingWrites', [writes(o.pending, text, FEW)]) : '',
    o.marked.length ? text(o.marked.length === 1 ? 'odataPendingReads' : 'odataPendingReadsMany', [operations(o.marked, text, FEW)]) : '',
    o.generic.length ? text(o.generic.length === 1 ? 'odataPendingGenericRead' : 'odataPendingGenericReadsMany', [operations(o.generic, text, FEW)]) : '',
    o.reads.length ? reached(users, text, FEW) : ''
  ].filter(Boolean).join('\n');
}

/** What has to be agreed to before `form` is saved over `stored`; nothing when a save opens and moves nothing. */
export function saveQuestion(stored: ODataServiceInput, form: ODataServiceInput, users: readonly ODataUsedBy[], fresh: boolean, text: Text): {title: string; message: string} | undefined {
  const o = opened(stored, form, fresh), change = odataCatalog.identityChange(stored, form), agents = users.map(u => u.agent), parts: string[] = [];
  const moves = agents.length > 0 && !!(change.runsAs || change.destination || change.servicePath || change.version);
  if (!moves && !o.count && !o.reads.length) return undefined;
  const one = (list: string[], single: string, many: string) => { if (list.length) parts.push(text(list.length === 1 ? single : many, [list.join(', ')])); };
  one(agents, 'odataIdentityAgentsOne', 'odataIdentityAgentsMany');
  if (moves) {
    const version = (v: string) => text(v === 'v4' ? 'odataVersionV4' : 'odataVersionV2');
    if (change.runsAs) parts.push(text(change.runsAs === 'technical' ? 'odataIdentityToTechnical' : 'odataIdentityToUser'));
    if (change.destination) parts.push(text('odataIdentityDestination', [change.destination.from, change.destination.to]));
    if (change.servicePath) parts.push(text('odataIdentityServicePath', [change.servicePath.from, change.servicePath.to]));
    if (change.version) parts.push(text('odataIdentityVersion', [version(change.version.from), version(change.version.to)]));
  }
  if (o.count) {
    const {allowed, others} = odataCatalog.writers(users);
    if (o.on) parts.push(text('odataWriteSwitchedOn'));
    parts.push(text('odataWriteSaveIntro', [writes(o.pending, text)]));
    if (!agents.length) parts.push(text('odataWriteNoAgents'));
    one(allowed, 'odataWriteAllowedOne', 'odataWriteAllowedMany'); one(others, 'odataWriteOthersOne', 'odataWriteOthersMany');
    parts.push(text('odataWriteAudited'));
  }
  if (o.marked.length) parts.push(text('odataReadSaveIntro', [operations(o.marked, text)]));
  if (o.generic.length) parts.push(text('odataGenericReadSaveIntro', [operations(o.generic, text)]));
  if (o.reads.length) parts.push(reached(users, text));
  const title = [moves, o.count, o.reads.length].filter(Boolean).length > 1 ? 'odataSaveConfirmTitle' : moves ? 'odataIdentityConfirmTitle' : o.count ? 'odataWriteConfirmTitle' : o.marked.length ? 'odataReadConfirmTitle' : 'odataGenericReadConfirmTitle';
  return {title: text(title), message: parts.join('\n\n')};
}
