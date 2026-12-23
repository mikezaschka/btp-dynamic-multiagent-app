/** What the home page says about the last days. Nothing here knows a control. */
import type { CostMonths } from '../shared/service/costTypes';
import type { Agent, JobRun, RunCost, WorkflowRun } from '../shared/service/types';
import type { WorkflowApproval } from '../shared/service/workflowApprovalTypes';
import { isInput } from '../shared/model/workflowApprovals';
import { cost, count, statusText, variant } from './show';

const DAY = 86_400_000;
/** So many runs of each kind are read; more in a week are said to be more. */
export const READ = 200;
export interface AnyRun { id: string; name: string; status: string; at: string; href: string; error: string }
export interface Attention { key: string; icon: string; title: string; detail: string; at: string; href: string }

export const allRuns = (jobs: JobRun[], flows: WorkflowRun[]): AnyRun[] => [
  ...jobs.map(r => ({id: r.id, name: r.agent_name || 'Deleted agent', status: r.status as string, at: r.started_at || '', href: `#/runs/${r.id}`, error: r.error || ''})),
  ...flows.map(r => ({id: r.id, name: r.workflow_name || 'Deleted workflow', status: r.status as string, at: r.started_at || '', href: `#/workflow-runs/${r.id}`, error: r.error || ''}))
].sort((a, b) => b.at.localeCompare(a.at));

export function week(runs: AnyRun[], full: boolean, now = Date.now()): {value: string; note: string} {
  const recent = runs.filter(r => now - Date.parse(r.at) < 7 * DAY), failed = recent.filter(r => ['failed', 'interrupted'].includes(r.status)).length, live = recent.filter(r => r.status === 'running').length;
  return {value: `${count(recent.length)}${full && recent.length === runs.length ? '+' : ''}`, note: [failed ? `${count(failed)} failed` : recent.length ? 'None failed' : 'Nothing ran', live ? `${live} running` : ''].filter(Boolean).join(', ')};
}
export function month(months?: CostMonths): {value: string; note: string} {
  const now = months?.months[0]?.estimated; if (!now) return {value: '–', note: 'No price is set'};
  return {value: cost(now as RunCost) || '–', note: now.complete ? 'Estimated' : 'Estimated, some models have no price'};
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
