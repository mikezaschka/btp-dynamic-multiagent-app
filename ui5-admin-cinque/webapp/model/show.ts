/** How the console words what the server sends: statuses, times, tokens, cost. */
import type { RunCost, RunUsage } from '../shared/service/types';

const STATUS: Record<string, [string, string]> = {
  running: ['information', 'Running'], success: ['positive', 'Succeeded'], failed: ['negative', 'Failed'], interrupted: ['critical', 'Interrupted'],
  degraded: ['critical', 'Degraded'], partial: ['critical', 'Partly succeeded'], waiting: ['information', 'Waiting for a person'], rejected: ['critical', 'Rejected'],
  skipped: ['neutral', 'Skipped'], approved: ['positive', 'Approved'], expired: ['neutral', 'Expired']
};
export const variant = (status: string): string => STATUS[status]?.[0] || 'neutral';
export const statusText = (status: string): string => STATUS[status]?.[1] || status;

export function when(iso?: string | null): string {
  if (!iso) return '';
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? '' : at.toLocaleString('en', {dateStyle: 'medium', timeStyle: 'short'});
}
export function duration(from?: string | null, to?: string | null): string {
  if (!from) return '';
  const s = Math.max(0, Math.round(((to ? Date.parse(to) : Date.now()) - Date.parse(from)) / 1000));
  if (!Number.isFinite(s)) return '';
  return s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${Math.floor(s / 3600)} h ${Math.floor(s % 3600 / 60)} min`;
}
export const count = (n: number): string => n.toLocaleString('en');
export const tokens = (u?: RunUsage | null): string => u ? `${count(u.total_tokens)} tokens (${count(u.input_tokens)} in, ${count(u.output_tokens)} out)` : '';
/** An estimate from the price table; "partly priced" when a model has no price. */
export function cost(c?: RunCost | null): string {
  if (!c || typeof c.amount !== 'number') return '';
  if (!c.complete && !c.amount) return 'No price for this model';
  const amount = c.amount > 0 && c.amount < 0.01 ? '< € 0.01' : `≈ € ${c.amount.toFixed(2)}`;
  return c.complete ? amount : `${amount} (partly priced)`;
}
export const triggerText = (trigger: string): string => ({manual: 'Run now', scheduler: 'Schedule', schedule: 'Schedule', invoke: 'Invoke API'})[trigger] || trigger;
/** A long description in a list of choices: its beginning says enough. */
export const short = (text: string, most = 120): string => text.length > most ? text.slice(0, most).replace(/\s+\S*$/, '') + '…' : text;
