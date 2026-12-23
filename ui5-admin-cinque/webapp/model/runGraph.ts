/**
 * What a run did, on the picture of its workflow. A run does not keep the
 * definition it ran with: where today's does not hold what ran, the picture is
 * made from the steps of the run itself. Nothing here knows a control.
 */
import type { WorkflowDetail, WorkflowItemRun, WorkflowRunDetail, WorkflowStepRun } from '../shared/service/types';
import { isInput } from '../shared/model/workflowApprovals';
import { kindOf } from '../shared/model/stepKinds';
import type { StepKind } from '../shared/service/types';
import { count, cost, duration, statusText, triggerText, when } from './show';
import { draw, EACH, graphOf, parts, START, type Drawing, type Graph, type GraphStep } from './workflowGraph';
import { KINDS, newStep } from './steps';

/** A step by its place, which is what a step of a run knows. */
export const placeKey = (branch: string | null, position: number): string => `${branch || ''}/${position}`;
const laneKey = (branch: string): string => `lane ${branch}`;
const OVER = ['success', 'failed', 'interrupted', 'partial', 'rejected', 'skipped'];
const nameOf = (s: GraphStep): string => kindOf(s.step) === 'agent' ? s.step.agent_name : kindOf(s.step);

function keyed(g: Graph): Graph {
  const lanes = new Map(g.branches.map(b => [b.uid, b.key])), no: Record<string, number> = {};
  return {...g, branches: g.branches.map(b => ({...b, uid: laneKey(b.key)})), steps: g.steps.map(s => {
    const branch = lanes.get(s.lane) || null, lane = branch ? laneKey(branch) : ''; no[lane] = (no[lane] || 0) + 1;
    return {...s, uid: placeKey(branch, no[lane]), lane};
  })};
}
/** The steps that ran, as a workflow. */
function fromRun(d: WorkflowRunDetail): Graph {
  const seen = new Map<string, WorkflowStepRun>(); for (const s of d.steps) if (!seen.has(placeKey(s.branch_key, s.position))) seen.set(placeKey(s.branch_key, s.position), s);
  const rows = [...seen].sort(([, a], [, b]) => a.position - b.position), once = rows.filter(([, s]) => !s.branch_key && !s.item_run_id);
  const branches = [...new Set([...d.items.flatMap(i => i.branches), ...rows.flatMap(([, s]) => s.branch_key || [])])];
  return {w: {}, branches: branches.map(key => ({uid: laneKey(key), key, description: ''})), steps: rows.map(([uid, s]) => {
    const kind = (s.agent_name in KINDS && s.agent_name !== 'agent' ? s.agent_name : 'agent') as StepKind, step = newStep(kind, s.branch_key), title = d.approvals?.find(a => placeKey(a.branch_key, a.position) === uid)?.title || '';
    if (kind === 'agent') step.agent_name = s.agent_name; else if (kind === 'approval') step.cfg!.approval_title = title; else if (kind === 'input') step.cfg!.input_title = title;
    step.fan_out = d.items.length > 0 && uid === once.at(-1)?.[0];
    return {uid, lane: s.branch_key ? laneKey(s.branch_key) : '', step};
  })};
}
/** Whether the workflow of today holds what ran, and nothing that should have run and did not. */
function holds(g: Graph, d: WorkflowRunDetail): boolean {
  const steps = new Map(g.steps.map(s => [s.uid, s])), ran = (key: string, item: string | null) => d.steps.some(s => s.item_run_id === item && placeKey(s.branch_key, s.position) === key), p = parts(g);
  const perItem = new Set([...p.lanes.flatMap(l => l.steps), ...p.after].map(s => s.uid));
  if (d.steps.some(s => { const key = placeKey(s.branch_key, s.position), step = steps.get(key); return !step || nameOf(step) !== s.agent_name || perItem.has(key) !== !!s.item_run_id; })) return false;
  if (d.items.some(i => i.branches.some(b => i.status !== 'failed' && !g.branches.some(x => x.key === b)))) return false;
  if (d.run.status === 'success' && !p.once.every(s => ran(s.uid, null))) return false;
  return d.items.filter(i => i.status === 'success').every(i => [...p.lanes.filter(l => i.branches.includes(l.branch.key)).flatMap(l => l.steps), ...p.after].every(s => ran(s.uid, i.id)));
}
export function runGraph(d: WorkflowRunDetail, w?: WorkflowDetail): {graph: Graph; changed: boolean} {
  const now = w && keyed(graphOf(w, {}));
  return now && holds(now, d) ? {graph: now, changed: false} : {graph: fromRun(d), changed: !!w};
}

export const itemName = (i: WorkflowItemRun): string => i.title || i.item_key;
export const perItem = (g: Graph, key: string): boolean => { const p = parts(g); return [...p.lanes.flatMap(l => l.steps), ...p.after].some(s => s.uid === key); };
export const stepRuns = (d: WorkflowRunDetail, key: string): WorkflowStepRun[] => d.steps.filter(s => placeKey(s.branch_key, s.position) === key);
/** How long, how much, for what. */
export const metaOf = (s: WorkflowStepRun): string => s.status === 'waiting' ? `Since ${when(s.started_at)}` : s.status === 'skipped' ? '' : [duration(s.started_at, s.finished_at), s.usage ? `${count(s.usage.total_tokens)} tokens` : '', cost(s.cost)].filter(Boolean).join(', ');

const WORST = ['waiting', 'running', 'failed', 'rejected', 'interrupted', 'success', 'skipped'];
const stateOf = (status: string): string => status === 'success' ? 'done' : status;
/** The picture for one item, or for all of them together. */
export function drawRun(d: WorkflowRunDetail, g: Graph, item: string, selected: string): Drawing {
  const over = OVER.includes(d.run.status), one = d.items.find(i => i.id === item), taken = new Set(one ? one.branches : d.items.flatMap(i => i.branches));
  const drawing = draw(g, [], selected), reached = new Set<string>([START, ...g.branches.filter(b => taken.has(b.key)).map(b => b.uid)]), states = new Map<string, string>([[START, 'done']]);
  const nodes = drawing.nodes.map(node => {
    if (node.key === START) return {...node, state: 'done', dimmed: false, description: [triggerText(d.run.trigger), d.run.created_by].filter(Boolean).join(', ')};
    const each = perItem(g, node.key), rows = stepRuns(d, node.key).filter(s => !each || !one || s.item_run_id === one.id), step = g.steps.find(s => s.uid === node.key)!;
    const lane = g.branches.find(b => b.uid === step.lane), off = !!one && !!lane && !taken.has(lane.key), ended = over || !!one && OVER.includes(one.status);
    if (!rows.length) return {...node, state: off || ended ? '' : 'pending', dimmed: off || ended, description: off ? 'Not on the way of this item' : ended ? 'Did not run' : 'Has not begun'};
    const status = WORST.find(x => rows.some(s => s.status === x)) || rows[0].status, tally = WORST.map(x => [rows.filter(s => s.status === x).length, statusText(x).toLowerCase()] as const).filter(([n]) => n);
    if (rows.some(s => s.status !== 'skipped')) reached.add(node.key); states.set(node.key, status);
    return {...node, state: stateOf(status), dimmed: status === 'skipped', description: rows.length > 1 ? tally.map(([n, text]) => `${n} ${text}`).join(', ') : metaOf(rows[0]) || statusText(status)};
  });
  const links = drawing.links.map(link => { const on = reached.has(link.from) && reached.has(link.to), to = states.get(link.to); return {...link, noAdd: true, state: !on ? '' : to === 'running' ? 'running' : 'done', dimmed: !on}; });
  const groups = drawing.groups.map(group => ({...group, noAdd: true, dimmed: group.isBranch && !reached.has(group.key), description: group.key === EACH ? one ? itemName(one) : d.items.length === 1 ? '1 item' : `${d.items.length} items` : group.description}));
  return {nodes, links, groups};
}
/** What is looked at first: what waits for a person, else what went wrong. */
export function firstLook(d: WorkflowRunDetail): {item: string; key: string} {
  const waits = d.approvals?.find(a => a.status === 'waiting'); if (waits) return {item: waits.item_run_id || '', key: placeKey(waits.branch_key, waits.position)};
  const failed = d.steps.find(s => s.status === 'failed'); if (failed) return {item: failed.item_run_id || '', key: placeKey(failed.branch_key, failed.position)};
  return {item: d.items.length === 1 ? d.items[0].id : '', key: ''};
}
export const waitText = (a: {kind?: any}): string => isInput(a) ? 'Waits for an answer' : 'Waits for a decision';
