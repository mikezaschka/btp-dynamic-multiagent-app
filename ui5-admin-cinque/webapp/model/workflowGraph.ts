/**
 * A workflow as the picture shows it: what is edited, the blocks, lanes and
 * lines made from it, and where a new or a moved step goes. The server knows a
 * list of steps with a branch and a position; the main line up to the step
 * that lists the items runs once, everything after it once for each item.
 * Nothing here knows a control.
 */
import { collectBranches, collectSteps, type UiStep } from '../shared/model/workflowSteps';
import { kindOf, stepListSummary, wireConfigFromUi } from '../shared/model/stepKinds';
import { parseMaxNewItems, validateWorkflowSteps } from '../shared/model/workflowStepRules';
import type { WorkflowDetail } from '../shared/service/types';
import { editorStep, KINDS } from './steps';

/** A step and a branch keep their key while they are edited: the name of a branch can be typed anew. */
export interface GraphStep { uid: string; lane: string; step: UiStep }
export interface GraphBranch { uid: string; key: string; description: string }
export interface Graph { w: Record<string, any>; steps: GraphStep[]; branches: GraphBranch[] }
/** Where something goes, as the flow asks for it: the keys of what is before and after, and of the group. */
export interface Spot { from: string; to: string; group: string }
export interface Problem { key: string; text: string; level: 'error' | 'warning' }

export const START = 'start', EACH = 'each', EVERY = 'every', FIRST = 'first';
let count = 0;
export const uid = (): string => `n${++count}`;
export const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export function graphOf(w: WorkflowDetail, settings: Record<string, any>): Graph {
  const branches = [...w.branches].sort((a, b) => a.position - b.position).map(b => ({uid: uid(), key: b.key, description: b.description || ''}));
  const steps = [...w.steps].sort((a, b) => a.position - b.position).map(s => ({uid: uid(), lane: branches.find(b => b.key === s.branch_key)?.uid || '', step: editorStep(copy(s))}));
  return {w: settings, steps, branches};
}

export const isFan = (s: GraphStep): boolean => !s.lane && s.step.fan_out && kindOf(s.step) === 'agent';
export interface Parts { once: GraphStep[]; fan?: GraphStep; lanes: {branch: GraphBranch; steps: GraphStep[]}[]; after: GraphStep[]; loops: boolean }
/** The order things run in. */
export function parts(g: Graph): Parts {
  const main = g.steps.filter(s => !s.lane), at = main.findIndex(isFan);
  return {once: at < 0 ? main : main.slice(0, at + 1), fan: main[at], lanes: g.branches.map(branch => ({branch, steps: g.steps.filter(s => s.lane === branch.uid)})), after: at < 0 ? [] : main.slice(at + 1), loops: at >= 0 || g.branches.length > 0};
}

export function titleOf({step}: GraphStep): string {
  const kind = kindOf(step), c = step.cfg;
  if (kind === 'agent') return step.agent_name || 'No agent chosen';
  return (kind === 'approval' ? c?.approval_title : kind === 'input' ? c?.input_title : '') || KINDS[kind].text;
}
/** Where a step stands, in words. */
export function placeOf(g: Graph, key: string): string {
  const p = parts(g), no = (list: GraphStep[]) => list.findIndex(s => s.uid === key) + 1;
  if (no(p.once)) return `Main line, step ${no(p.once)}`;
  if (no(p.after)) return `For each item${p.lanes.length ? ', after the branches' : ''}, step ${no(p.after)}`;
  const lane = p.lanes.find(l => no(l.steps));
  return lane ? `Branch ${lane.branch.key || 'without a key'}, step ${no(lane.steps)}` : '';
}
/** What the step works on. */
export function receives(g: Graph, key: string): string {
  const p = parts(g);
  const before = (list: GraphStep[]) => { const i = list.findIndex(s => s.uid === key); return i > 0 ? `What ${titleOf(list[i - 1])} hands on.` : i; };
  for (const [list, first] of [[p.once, ''], ...p.lanes.map(l => [l.steps, 'The text of the item.'] as const), [p.after, p.lanes.length ? 'The results of the branches this item took.' : 'The text of the item.']] as const) {
    const found = before(list as GraphStep[]);
    if (found === 0) return first; if (typeof found === 'string') return found;
  }
  return '';
}

/** The steps as the server takes them, in the order of `g.steps`. */
export const wireSteps = (g: Graph, strict = false) => collectSteps(g.steps.map(s => ({...s.step, branch_key: g.branches.find(b => b.uid === s.lane)?.key.trim() || null})), strict, 'New items per run must be a whole number from 1 to 500.');
export const wireBranches = (g: Graph) => collectBranches(g.branches.map((b, i) => ({key: b.key, description: b.description, position: i + 1})));
/** What tells whether something is changed. Text that cannot be sent yet counts as it was typed. */
export function stateOf(g: Graph): unknown {
  return {w: g.w, branches: g.branches.map(b => [b.key, b.description]), steps: wireSteps(g).map((s, i) => {
    try { wireConfigFromUi(kindOf(g.steps[i].step), g.steps[i].step.cfg); return s; } catch { return {...s, config: g.steps[i].step.cfg}; }
  })};
}

/** What is still wrong. An error keeps it from being saved. */
export function problems(g: Graph, agents: string[]): Problem[] {
  const out: Problem[] = [], wire = wireSteps(g), rules = validateWorkflowSteps(wire), p = parts(g);
  g.steps.forEach((s, i) => {
    const kind = kindOf(s.step);
    let text = kind === 'agent' && !s.step.agent_name ? 'Choose an agent.' : '';
    if (!text && isFan(s) && parseMaxNewItems(s.step.max_new_items_text) === null) text = 'New items per run must be a whole number from 1 to 500.';
    if (!text && kind !== 'agent') try { wireConfigFromUi(kind, s.step.cfg); } catch (e) { text = (e as Error).message; }
    text ||= rules[i] || '';
    if (text) out.push({key: s.uid, text, level: 'error'});
    else if (kind === 'agent' && !agents.includes(s.step.agent_name)) out.push({key: s.uid, text: 'This agent is switched off or does not exist.', level: 'warning'});
  });
  if (!g.steps.length && g.w.enabled) out.push({key: FIRST, text: 'A workflow that is switched on needs a step.', level: 'error'});
  for (const {branch, steps} of p.lanes) {
    const key = branch.key.trim();
    const text = !key ? 'Give the branch a key.' : g.branches.some(b => b !== branch && b.key.trim() === key) ? 'Another branch has this key.' : !steps.length ? 'Add a step to this branch.' : '';
    if (text) out.push({key: branch.uid, text, level: 'error'});
  }
  if (p.lanes.length && !p.fan) out.push({key: EACH, text: 'Branches run for each item: an agent of the main line has to list the items.', level: 'error'});
  return out;
}

/** One line about a step: what it is told, or how long it waits for a person. */
function aboutOf({step}: GraphStep): string {
  const kind = kindOf(step), hours = Number(kind === 'approval' ? step.cfg?.approval_hours : step.cfg?.input_hours);
  if (kind !== 'approval' && kind !== 'input') return stepListSummary(step);
  return hours ? `Waits up to ${hours % 24 ? `${hours} hours` : hours === 24 ? 'a day' : `${hours / 24} days`}` : '';
}

export interface Drawing { nodes: any[]; links: any[]; groups: any[] }
/** The picture. Rows of one kind have the same properties, so that a binding never meets a missing one. */
export function draw(g: Graph, wrong: Problem[], selected = ''): Drawing {
  const p = parts(g), cap = p.fan?.step.max_new_items_text, issue = (key: string) => { const found = wrong.find(x => x.key === key); return {issue: found?.text || '', issueLevel: found?.level || 'error'}; };
  const node = (s: GraphStep, group: string, list: GraphStep[]) => {
    const kind = kindOf(s.step), k = KINDS[kind], at = list.indexOf(s), fan = isFan(s), heading = titleOf(s);
    return {key: s.uid, group, heading, kind: fan ? cap ? `Agent, lists up to ${cap}` : 'Agent, lists the items' : heading === k.text ? '' : k.text, description: aboutOf(s), icon: k.icon, fixed: fan, noAdd: false, isStep: true, selected: s.uid === selected, fan,
      up: !fan && at > 0, down: !fan && at < list.length - 1 && !isFan(list[at + 1]), ...issue(s.uid)};
  };
  const link = (from: string, to: string, noAdd = false) => ({key: `${from}>${to}`, from, to, noAdd}), chain = (list: GraphStep[]) => list.slice(1).map((s, i) => link(list[i].uid, s.uid));
  const group = (key: string, more: object) => ({key, group: '', heading: '', description: '', variant: 'lane', selected: key === selected, noAdd: false, up: false, down: false, isBranch: false, isEach: false, ...issue(key), ...more});
  const w = g.w, nodes: any[] = [{key: START, group: '', heading: 'Start', kind: '', description: `Run now${w.api_slug ? ' or the scheduler' : ''}${w.run_as_principal ? `, as ${w.run_as_principal}` : ''}`, icon: 'player-play', fixed: true, noAdd: true, isStep: false, selected: false, fan: false, up: false, down: false, issue: '', issueLevel: 'error'}];
  const links = chain(p.once), groups: any[] = [];
  nodes.push(...p.once.map(s => node(s, '', p.once)));
  if (p.once.length) links.unshift(link(START, p.once[0].uid));
  else { groups.push(group(FIRST, {heading: 'The first step', description: 'Choose what runs first.', issue: ''})); links.push(link(START, FIRST, true)); }
  if (!p.loops) return {nodes, links, groups};

  const many = Number(w.max_parallel_items) || 1;
  groups.push(group(EACH, {variant: 'frame', heading: 'For each item', description: many > 1 ? `${many} at a time` : 'One at a time', noAdd: true, isEach: true}));
  const last = p.once.at(-1)?.uid || FIRST;
  for (const {branch, steps} of p.lanes) {
    groups.push(group(branch.uid, {group: EACH, heading: branch.key.trim() || 'No key yet', description: branch.description, isBranch: true, up: branch !== p.lanes[0].branch, down: branch !== p.lanes.at(-1)!.branch}));
    nodes.push(...steps.map(s => node(s, branch.uid, steps)));
    links.push(link(last, branch.uid, true), ...chain(steps));
    if (p.after.length) links.push(link(branch.uid, p.after[0].uid));
  }
  if (!p.lanes.length) {
    if (p.after.length) links.push(link(last, p.after[0].uid));
    else { groups.push(group(EVERY, {group: EACH, heading: 'Every item', description: 'Add a step, or branches.'})); links.push(link(last, EVERY, true)); }
  }
  nodes.push(...p.after.map(s => node(s, EACH, p.after))); links.push(...chain(p.after));
  return {nodes, links, groups};
}

/** Puts a step at a place: a new one, or one that is taken from where it is. */
export function put(g: Graph, moved: GraphStep, {from, to, group}: Spot): Graph {
  const lane = g.branches.some(b => b.uid === group) ? group : '', steps = g.steps.filter(s => s.uid !== moved.uid), find = (key: string) => steps.findIndex(s => s.uid === key && s.lane === lane);
  const before = find(to), after = find(from), at = after >= 0 ? after + 1 : before >= 0 ? before : steps.length;
  steps.splice(at, 0, {...moved, lane});
  return {...g, steps};
}
/** Changes places with the step before or after it on the same line. */
export function shift(g: Graph, key: string, by: -1 | 1): Graph {
  const steps = g.steps.slice(), i = steps.findIndex(s => s.uid === key); let to = i;
  do to += by; while (steps[to] && steps[to].lane !== steps[i].lane);
  if (steps[to]) [steps[i], steps[to]] = [steps[to], steps[i]];
  return {...g, steps};
}
export function shiftBranch(g: Graph, key: string, by: -1 | 1): Graph {
  const branches = g.branches.slice(), i = branches.findIndex(b => b.uid === key), to = i + by;
  if (branches[to]) [branches[i], branches[to]] = [branches[to], branches[i]];
  return {...g, branches};
}
/** The lines a step can stand on: the main line, a branch, and what runs for each item after the branches. */
export const spots = (g: Graph): {key: string; text: string}[] => {
  const {fan, lanes} = parts(g);
  return [{key: 'once', text: 'Main line'}, ...lanes.map(l => ({key: l.branch.uid, text: `Branch ${l.branch.key || 'without a key'}`})), ...(fan ? [{key: 'after', text: lanes.length ? 'For each item, after the branches' : 'For each item'}] : [])];
};
export const spotOf = (g: Graph, step: GraphStep): string => step.lane || (parts(g).after.includes(step) ? 'after' : 'once');
export function without(g: Graph, keys: string[]): Graph {
  return {...g, steps: g.steps.filter(s => !keys.includes(s.uid) && !keys.includes(s.lane)), branches: g.branches.filter(b => !keys.includes(b.uid))};
}
/** A second one of a step. Only one step lists the items. */
export const twin = (s: GraphStep): GraphStep => ({...copy(s), uid: uid(), step: {...copy(s.step), fan_out: false, max_new_items_text: ''}});
export function newBranch(g: Graph): GraphBranch {
  let n = g.branches.length + 1; while (g.branches.some(b => b.key === `branch-${n}`)) n++;
  return {uid: uid(), key: `branch-${n}`, description: ''};
}
