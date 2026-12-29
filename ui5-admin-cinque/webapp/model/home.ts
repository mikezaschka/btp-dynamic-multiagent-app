/** What the home page says about the last days. Nothing here knows a control. */
import type { CostMonths } from '../shared/service/costTypes';
import type { Agent, JobRun, RunCost, WorkflowRun } from '../shared/service/types';
import type { WorkflowApproval } from '../shared/service/workflowApprovalTypes';
import { isInput } from '../shared/model/workflowApprovals';
import { cost, count, statusText, variant } from './show';

const DAY = 86_400_000, SPAN = 14, BARS = 6;
/** So many runs of each kind are read; more in a week are said to be more. */
export const READ = 200;
export interface AnyRun { id: string; name: string; status: string; at: string; href: string; error: string }
export interface Attention { key: string; icon: string; title: string; detail: string; at: string; href: string }

export const allRuns = (jobs: JobRun[], flows: WorkflowRun[]): AnyRun[] => [
  ...jobs.map(r => ({id: r.id, name: r.agent_name || 'Deleted agent', status: r.status as string, at: r.started_at || '', href: `#/runs/${r.id}`, error: r.error || ''})),
  ...flows.map(r => ({id: r.id, name: r.workflow_name || 'Deleted workflow', status: r.status as string, at: r.started_at || '', href: `#/workflow-runs/${r.id}`, error: r.error || ''}))
].sort((a, b) => b.at.localeCompare(a.at));

const failed = (r: AnyRun) => ['failed', 'interrupted'].includes(r.status);
/** The oldest run that was read, where there may be older ones that were not. */
const since = (runs: AnyRun[], full: boolean): number => full && runs.length ? Date.parse(runs.at(-1)!.at) : 0;

export interface Tile { label: string; value: string; note: string; href: string }
export function week(runs: AnyRun[], full: boolean, now = Date.now()): Omit<Tile, 'label' | 'href'> {
  const within = (from: number, to: number) => runs.filter(r => { const age = now - Date.parse(r.at); return age >= from * DAY && age < to * DAY; });
  const recent = within(0, 7), before = within(7, 14).length, bad = recent.filter(failed).length, live = recent.filter(r => r.status === 'running').length, cut = since(runs, full), change = recent.length - before;
  // Without a week before there is nothing to compare with.
  const against = !before || cut > now - 14 * DAY ? '' : change ? `${count(Math.abs(change))} ${change > 0 ? 'more' : 'fewer'} than the week before` : 'as many as the week before';
  return {value: `${count(recent.length)}${cut > now - 7 * DAY ? '+' : ''}`, note: [bad ? `${count(bad)} failed` : recent.length ? 'None failed' : 'Nothing ran', live ? `${live} running` : '', against].filter(Boolean).join(', ')};
}
export function month(months?: CostMonths): {value: string; note: string} {
  const now = months?.months[0]?.estimated; if (!months) return {value: '–', note: 'Could not be read'}; if (!now) return {value: '–', note: months.months[0]?.by_model.length ? 'No price is set' : 'No tokens counted'};
  return {value: cost(now as RunCost) || '–', note: now.complete ? 'Estimated' : 'Estimated, some models have no price'};
}

export interface Series { name: string; color: string; points: {label: string; value: number}[] }
const KINDS: {name: string; color: string; is: (r: AnyRun) => boolean}[] = [
  {name: 'Succeeded', color: 'positive', is: r => r.status === 'success'}, {name: 'Failed', color: 'negative', is: failed},
  {name: 'Partly or declined', color: 'warning', is: r => ['partial', 'rejected'].includes(r.status)}, {name: 'Not finished', color: 'information', is: r => ['running', 'waiting'].includes(r.status)}
];
/** A series for each way a run can end that is there: one that is always 0 is only a line in the legend. */
const byResult = (labels: string[], runs: AnyRun[], of: (r: AnyRun) => string): Series[] => KINDS.filter(k => runs.some(k.is))
  .map(k => ({name: k.name, color: k.color, points: labels.map(label => ({label, value: runs.filter(r => of(r) === label && k.is(r)).length}))}));
const dayOf = (at: number | string): string => new Intl.DateTimeFormat('en', {month: 'short', day: 'numeric'}).format(new Date(at));
const recentOf = (runs: AnyRun[], now: number): AnyRun[] => { const first = new Date(now); first.setHours(0, 0, 0, 0); first.setDate(first.getDate() - SPAN + 1); return runs.filter(r => Date.parse(r.at) >= first.getTime()); };

/** How many runs there were on each of the last days, and how they ended. */
export function days(runs: AnyRun[], now = Date.now()): Series[] {
  const labels = Array.from({length: SPAN}, (_, i) => { const d = new Date(now); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - SPAN + 1 + i); return dayOf(d.getTime()); });
  return byResult(labels, recentOf(runs, now), r => dayOf(r.at));
}
/** What ran most in the same days, the busiest first. */
export function busiest(runs: AnyRun[], now = Date.now()): Series[] {
  const recent = recentOf(runs, now), times = new Map<string, number>(); for (const r of recent) times.set(r.name, (times.get(r.name) || 0) + 1);
  const names = [...times].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, BARS).map(([name]) => name);
  return byResult(names, recent.filter(r => names.includes(r.name)), r => r.name);
}
export const span = (runs: AnyRun[], full: boolean, now = Date.now()): string => since(runs, full) > now - SPAN * DAY ? `The newest ${READ} of agents and of workflows` : `The last ${SPAN} days`;

const SOURCES: Record<string, string> = {chat: 'Chat', job: 'Agent runs', workflow_step: 'Workflows', dashboard: 'Dashboards'};
/** What the models cost in each month and where; the tokens as long as there is no price. */
export function usage(months?: CostMonths): {title: string; note: string; unit: string; series: Series[]} {
  const all = [...(months?.months || [])].reverse(), name = (m: string) => new Intl.DateTimeFormat('en', {month: 'short', timeZone: 'UTC'}).format(new Date(`${m}-01T00:00:00Z`));
  const priced = all.filter(m => m.estimated), sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
  if (priced.length) {
    const split = Object.entries(SOURCES).filter(([key]) => all.some(m => m.by_source[key])).map(([key, label], i) => ({name: label, color: String(i + 1), points: all.map(m => ({label: name(m.month), value: m.by_source[key] || 0}))}));
    return {title: 'Cost by month', unit: '€', note: `In euros, estimated${priced.every(m => m.estimated!.complete) ? ' from the prices in Settings' : '; some models have no price'}`, series: split.length ? split : [{name: 'Cost', color: '', points: all.map(m => ({label: name(m.month), value: m.estimated?.amount || 0}))}]};
  }
  const tokens = all.map(m => ({label: name(m.month), value: sum(m.by_model.map(r => r.input_tokens + r.output_tokens))}));
  return {title: 'Tokens by month', unit: '', note: 'What models read and wrote. With prices in Settings it is the cost.', series: tokens.some(t => t.value) ? [{name: 'Tokens', color: '', points: tokens}] : []};
}
/** What somebody has to look at: a person is asked, an agent cannot reach a system, or the last run of something failed. */
export function attention(waiting: WorkflowApproval[], agents: Agent[], trouble: Map<string, string[]>, runs: AnyRun[], now = Date.now()): Attention[] {
  const last = new Map<string, AnyRun>(); for (const r of runs) { const key = `${r.href.split('/')[1]} ${r.name}`; if (r.status !== 'running' && !last.has(key)) last.set(key, r); }
  return [
    ...waiting.map(a => ({key: `w${a.id}`, icon: 'user-check', title: a.title, detail: [a.workflow_name, a.item_title, isInput(a) ? 'waits for an answer' : 'waits for a decision'].filter(Boolean).join(', '), at: a.created_at || '', href: `#/workflow-runs/${a.workflow_run_id}`})),
    ...agents.filter(a => a.enabled && trouble.has(a.name)).map(a => ({key: `a${a.id}`, icon: 'plug-connected', title: `${a.name} cannot reach a system`, detail: trouble.get(a.name)!.join(' '), at: '', href: `#/agents/${a.id}`})),
    ...[...last.values()].filter(r => r.status === 'failed' && now - Date.parse(r.at) < 7 * DAY).map(r => ({key: `r${r.id}`, icon: 'alert-circle', title: `${r.name} failed`, detail: r.error || 'Its last run did not work.', at: r.at, href: r.href}))
  ];
}
export const latest = (runs: AnyRun[], n: number) => runs.slice(0, n).map(r => ({...r, variant: variant(r.status), statusText: statusText(r.status)}));
