/**
 * Routines: a prompt that runs by itself, daily or weekly. The server keeps
 * the schedule in UTC; the reader sees and sets it on their own clock. The
 * rules are those of agents/webchat/routines.py, which stays the judge. Pure
 * functions, no HTTP and no DOM.
 */
import { when } from './inbox';

export interface Schedule { kind: string; time: string; weekday?: number | null }
export interface Routine {
  id: string; name: string; agent_ref: string | null; agent_name: string | null; prompt: string; schedule: Schedule; enabled: boolean;
  next_run_at: string | null; last_run_at: string | null; last_status: string | null; last_error: string | null; last_conversation_id: string | null; failures: number;
}
export interface Form { name: string; agent_ref: string; prompt: string; kind: string; weekday: string; time: string; enabled: boolean }
export type FormErrors = Partial<Record<'name' | 'prompt' | 'time', string>>;

export const PROMPT_MAX = 4000;
/** The server switches a routine off after this many failed runs in a row. */
const MAX_FAILURES = 5;
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const weekdays = WEEKDAYS.map((text, key) => ({key: String(key), text}));
const DAY = 1440;
const ERRORS: Record<string, string> = {
  agent_unavailable: 'Its agent is not available to routines any more.',
  timeout: 'It took longer than 10 minutes and was stopped.',
  interrupted: 'The app was restarted while it ran.',
  model_unavailable: 'The model is not available.',
  credential_required: 'A tool needed your sign-in, which a routine does not have.'
};
const FAILED = 'The run failed.';

/** Minutes east of UTC, now. A routine moves by an hour when the clocks change. */
export const localOffset = (now: Date) => -now.getTimezoneOffset();
function minutes(time: string): number | null {
  const m = /^([01][0-9]|2[0-3]):([0-5][0-9])$/.exec(time || '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
function shift(s: Schedule, by: number): Schedule {
  const total = (minutes(s.time) ?? 0) + by, days = Math.floor(total / DAY), rest = total - days * DAY;
  const time = `${String(Math.floor(rest / 60)).padStart(2, '0')}:${String(rest % 60).padStart(2, '0')}`;
  return s.kind === 'weekly' ? {kind: 'weekly', time, weekday: ((((s.weekday || 0) + days) % 7) + 7) % 7} : {kind: 'daily', time};
}
export const toLocal = (s: Schedule, offset: number) => shift(s, offset);
export const toUtc = (s: Schedule, offset: number) => shift(s, -offset);

/** "Every Monday at 7:30 AM", on the reader's clock. */
export function scheduleText(s: Schedule, offset: number): string {
  const local = toLocal(s, offset), at = minutes(local.time)!;
  const clock = new Date(2000, 0, 1, Math.floor(at / 60), at % 60).toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit'});
  return `every ${local.kind === 'weekly' ? WEEKDAYS[local.weekday!] : 'day'} at ${clock}`;
}

/** How the last run went. A switched-off routine says why, where the server did it. */
function lastRun(r: Routine, now: Date): {variant: string; text: string; detail: string} {
  const at = when(r.last_run_at, now), said = (word: string) => at ? `${word}: ${at}` : word;
  const gone = !r.enabled && r.last_error === 'agent_unavailable' ? 'It was switched off: its agent is not available any more.' : '';
  switch (r.last_status) {
    case 'running': return {variant: 'information', text: 'Running now', detail: ''};
    case 'completed': return {variant: 'positive', text: said('Last run completed'), detail: gone};
    case 'canceled': return {variant: 'neutral', text: said('Last run was stopped'), detail: gone};
    case 'failed': return {variant: 'negative', text: said('Last run failed'), detail: gone || ERRORS[r.last_error || ''] || FAILED};
    // Switched off by the server: after failed runs, or because its agent went away.
    case 'disabled': return {variant: 'negative', text: r.failures >= MAX_FAILURES ? said('Last run failed') : 'Switched off',
      detail: gone || (r.failures >= MAX_FAILURES ? `It was switched off after ${MAX_FAILURES} failed runs in a row. ${ERRORS[r.last_error || ''] || ''}`.trim() : 'It was switched off.')};
    default: return {variant: 'neutral', text: at ? `Last run: ${at}` : 'Has not run yet', detail: gone};
  }
}

export function rowView(r: Routine, now: Date, offset: number, busy: boolean, error = '') {
  const last = lastRun(r, now), running = r.last_status === 'running';
  return {id: r.id, name: r.name, enabled: r.enabled, about: `${r.agent_name || 'Orchestrator'}, ${scheduleText(r.schedule, offset)}`,
    next: r.enabled ? `Next run: ${when(r.next_run_at, now) || 'not planned yet'}` : 'Switched off. It runs only when you start it.',
    variant: last.variant, last: last.text, detail: last.detail, running, may: !busy, mayRun: !busy && !running, error,
    answer: r.last_conversation_id && !running ? `#/chat/${encodeURIComponent(r.last_conversation_id)}` : ''};
}

/** The agents a routine may use: it runs with basic access. One that is gone stays visible until another is chosen. */
export function agentChoices(mine: any[], shared: any[], r?: Routine) {
  const basic = (list: any[], kind: string) => list.filter(a => a.tier !== 'advanced').map(a => ({key: a.ref, text: a.name, detail: kind}));
  const all = [{key: '', text: 'Orchestrator', detail: 'Asks the other agents'}, ...basic(mine, 'My agent'), ...basic(shared, 'Shared agent')];
  if (r?.agent_ref && !all.some(a => a.key === r.agent_ref)) all.push({key: r.agent_ref, text: r.agent_name || 'Unknown agent', detail: 'Not available any more'});
  return all;
}

export function formOf(r: Routine | undefined, offset: number): Form {
  if (!r) return {name: '', agent_ref: '', prompt: '', kind: 'daily', weekday: '0', time: '07:00', enabled: true};
  const s = toLocal(r.schedule, offset);
  return {name: r.name, agent_ref: r.agent_ref || '', prompt: r.prompt, kind: s.kind, weekday: String(s.weekday ?? 0), time: s.time, enabled: r.enabled};
}

const BAD = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
export function check(f: Form, others: string[]): FormErrors {
  const errors: FormErrors = {}, name = f.name.trim(), length = [...f.prompt].length;
  if (!/^[A-Za-z0-9][A-Za-z0-9 _.()-]{0,63}$/.test(name)) errors.name = 'Use 1 to 64 letters, digits, spaces and . _ - ( ), with a letter or digit first.';
  else if (others.some(n => n.toLowerCase() === name.toLowerCase())) errors.name = 'You already have a routine of this name.';
  if (!f.prompt.trim()) errors.prompt = 'Write what the agent should do.';
  else if (length > PROMPT_MAX) errors.prompt = 'Use at most 4,000 characters.';
  else if (BAD.test(f.prompt.replace(/\r\n?/g, '\n'))) errors.prompt = 'Remove the control characters.';
  if (minutes(f.time) == null) errors.time = 'Enter a time of day.';
  return errors;
}
export function bodyOf(f: Form, offset: number) {
  return {name: f.name.trim(), agent_ref: f.agent_ref || null, prompt: f.prompt, schedule: toUtc({kind: f.kind, time: f.time, weekday: Number(f.weekday)}, offset), enabled: f.enabled};
}
/** The stored routine with its switch turned: the schedule goes back as it came. */
export function switched(r: Routine, enabled: boolean) {
  const {kind, time, weekday} = r.schedule;
  return {name: r.name, agent_ref: r.agent_ref, prompt: r.prompt, schedule: kind === 'weekly' ? {kind, time, weekday} : {kind, time}, enabled};
}
export const lengthText = (prompt: string) => `${[...prompt].length.toLocaleString('en-US')} of 4,000 characters`;
/** A refused save goes to the field it is about. */
export function failure(status: number, detail: string): {to: 'name' | 'agent' | 'form'; text: string} {
  if (status === 409) return {to: 'name', text: 'You already have a routine of this name.'};
  if (status === 422 && /agent/i.test(detail)) return {to: 'agent', text: detail === 'Unknown agent' ? 'This agent is not available any more. Choose another one.' : detail};
  return {to: 'form', text: detail};
}
