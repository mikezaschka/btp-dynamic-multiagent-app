/**
 * Saved dashboards: an agent hands in new data when the reader asks for it.
 * The wording of a refresh and the checks of the form. The rules are those of
 * agents/webchat/dashboard_routes.py, which stays the judge. Pure functions,
 * no HTTP and no DOM.
 */
import { when } from './inbox';

export interface Summary {
  id: string; title: string; description: string | null; agent: {ref: string; name: string | null; usable: boolean}; refresh_mode: string; refreshing: boolean;
  last_refreshed_at: string | null; last_refresh_status: string; last_refresh_error: string | null; updated_at: string;
}
export interface Dashboard extends Summary {
  refresh_prompt: string; layout: {widgets: any[]}; revision: number; stale_after_minutes: number; stale: boolean; snapshot: {id: string; created_at: string; data: any} | null;
}
export interface Agent { ref: string; name: string; kind: string; tier: string }
export interface Row { id: string; title: string; hidden: boolean }
export interface Form { title: string; description: string; agent_ref: string; prompt: string; mode: string; stale: string }

export const MEDIA_TYPE = 'application/vnd.sap-btp-agent.dashboard+json';
export const isDashboard = (file: any): boolean => String(file?.media_type || '') === MEDIA_TYPE;
export const MAX = 50;
const PROMPT_MAX = 4000;

const ERRORS: Record<string, string> = {
  sign_in_needed: 'A service this dashboard reads needs you to sign in again.',
  agent_unavailable: 'Its agent is not available to you any more. Choose another one under Edit.',
  invalid_data: 'The agent did not return the data in the expected form.',
  no_result: 'The agent answered without data.',
  timeout: 'It took longer than 5 minutes and was stopped.',
  model_unavailable: 'The model is not available right now.',
  interrupted: 'The app was restarted while it ran.',
  canceled: 'It was stopped.'
};

/** How fresh the data is, and what went wrong the last time. */
export function stateOf(d: Summary, now: Date) {
  const at = when(d.last_refreshed_at, now), failed = !d.refreshing && d.last_refresh_status === 'failed';
  const refreshed = at ? `Refreshed: ${at}` : 'Not refreshed since it was saved';
  return {
    variant: d.refreshing ? 'information' : failed ? 'negative' : d.last_refresh_status === 'ok' ? 'positive' : 'neutral',
    state: d.refreshing ? 'Refreshing' : failed ? 'The last refresh failed' : refreshed, running: d.refreshing,
    error: failed ? `The last refresh failed. ${ERRORS[d.last_refresh_error || ''] || 'Try again.'}` : '', signIn: failed && d.last_refresh_error === 'sign_in_needed',
    // With a failure the state no longer says how old the data is.
    since: failed ? refreshed : ''
  };
}
export const agentText = (d: Summary) => d.agent.name ? d.agent.usable ? d.agent.name : `${d.agent.name}, not available any more` : 'Its agent is gone';
export function rowView(d: Summary, now: Date) {
  return {id: d.id, title: d.title, description: d.description || '', agent: agentText(d), href: `#/dashboards/${encodeURIComponent(d.id)}`, ...stateOf(d, now)};
}

/** Whether opening it starts a refresh. One that failed waits for the reader: it must not run a model on every visit. */
export const refreshOnOpen = (d: Dashboard): boolean => d.stale && !d.refreshing && d.agent.usable && d.last_refresh_status !== 'failed';

// ---------------------------------------------------------------- saving one from an answer

/** What was asked right before the answer that holds the file. */
export function askedFor(messages: any[], file: string): {prompt: string; agents: string[]} {
  const i = messages.findIndex(m => m.role === 'assistant' && (m.files || []).some((f: any) => f.id === file));
  const asked = i < 0 ? undefined : messages.slice(0, i).reverse().find(m => m.role === 'user');
  const agents = i < 0 ? [] : (messages[i].parts || []).filter((p: any) => p.type === 'agent' && !p.parent).map((p: any) => `admin:${p.agent}`);
  return {prompt: [...String(asked?.content || '').trim()].slice(0, PROMPT_MAX).join(''), agents: [...new Set<string>(agents)]};
}
/** The agent of the conversation, or the one agent that was asked for this answer. Otherwise the reader chooses. */
export function firstAgent(offered: Agent[], conversation: string, asked: string[]): string {
  const may = (ref: string) => offered.some(a => a.ref === ref);
  if (may(conversation)) return conversation;
  const some = asked.filter(may);
  return some.length === 1 ? some[0] : '';
}
export function agentChoices(offered: Agent[], current?: Summary['agent']) {
  const all = offered.map(a => ({key: a.ref, text: a.name, detail: a.kind === 'mine' ? 'My agent' : 'Shared agent'}));
  if (current?.ref && !all.some(a => a.key === current.ref)) all.push({key: current.ref, text: current.name || 'Unknown agent', detail: 'Not available any more'});
  return all;
}

// ---------------------------------------------------------------- the form

export const formOf = (d: Dashboard): Form => ({title: d.title, description: d.description || '', agent_ref: d.agent.ref, prompt: d.refresh_prompt, mode: d.refresh_mode, stale: String(d.stale_after_minutes)});
export const rowsOf = (d: Dashboard): Row[] => d.layout.widgets.map((w, i) => ({id: w.id, title: w.title || `Widget ${i + 1}`, hidden: w.hidden === true}));
export const lengthText = (prompt: string) => `${[...prompt].length.toLocaleString('en-US')} of 4,000 characters`;

const BAD = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const lines = (text: string) => text.replace(/\r\n?/g, '\n');
export type Field = 'title' | 'description' | 'agent' | 'prompt' | 'stale';
export function check(f: Form): Partial<Record<Field, string>> {
  const errors: Partial<Record<Field, string>> = {}, minutes = Number(f.stale);
  if (!f.title.trim()) errors.title = 'Give it a title.'; else if (f.title.trim().length > 120) errors.title = 'Use at most 120 characters.';
  if (f.description.trim().length > 300) errors.description = 'Use at most 300 characters.';
  if (!f.agent_ref) errors.agent = 'Choose the agent that gets the new data.';
  if (!f.prompt.trim()) errors.prompt = 'Write what the agent should get.';
  else if ([...lines(f.prompt)].length > PROMPT_MAX) errors.prompt = 'Use at most 4,000 characters.';
  else if (BAD.test(lines(f.prompt))) errors.prompt = 'Remove the control characters.';
  if (f.mode === 'on_open' && !(/^\d+$/.test(f.stale.trim()) && minutes >= 5 && minutes <= 10080)) errors.stale = 'Enter 5 to 10,080 minutes.';
  return errors;
}
export function saveBody(file: string, f: Form) {
  return {file_id: file, title: f.title.trim(), agent_ref: f.agent_ref, refresh_prompt: lines(f.prompt), refresh_mode: f.mode, ...(f.mode === 'on_open' ? {stale_after_minutes: Number(f.stale)} : {})};
}
/** Only what is different, with the stamp of what the reader saw. Null: nothing is. */
export function patchBody(d: Dashboard, f: Form, rows: Row[]): Record<string, unknown> | null {
  const body: Record<string, unknown> = {}, before = formOf(d);
  if (f.title.trim() !== before.title) body.title = f.title.trim();
  if (f.description.trim() !== before.description) body.description = f.description.trim() || null;
  if (f.agent_ref !== before.agent_ref) body.agent_ref = f.agent_ref;
  if (lines(f.prompt) !== before.prompt) body.refresh_prompt = lines(f.prompt);
  if (f.mode !== before.mode) body.refresh_mode = f.mode;
  if (f.mode === 'on_open' && f.stale.trim() !== before.stale) body.stale_after_minutes = Number(f.stale);
  if (JSON.stringify(rows) !== JSON.stringify(rowsOf(d))) body.widgets = rows.map(({id, hidden}) => ({id, hidden}));
  return Object.keys(body).length ? {expected_updated_at: d.updated_at, ...body} : null;
}
export function moved(rows: Row[], id: string, index: number): Row[] {
  const row = rows.find(r => r.id === id);
  if (!row) return rows;
  const rest = rows.filter(r => r !== row); rest.splice(index, 0, row); return rest;
}

/** A refused save goes to the field it is about. */
export function failure(status: number, detail: string): {to: Field | 'form'; text: string} {
  const field = /^([a-z_]+): /.exec(detail)?.[1], to = ({title: 'title', description: 'description', agent_ref: 'agent', refresh_prompt: 'prompt', stale_after_minutes: 'stale'} as Record<string, Field>)[field || ''];
  if (status === 422 && to) return {to, text: detail.slice(field!.length + 2).replace(/^./, c => c.toUpperCase())};
  if (status === 422 && detail === 'Unknown agent') return {to: 'agent', text: 'This agent is not available any more. Choose another one.'};
  if (status === 422 && detail.startsWith('This agent cannot refresh dashboards')) return {to: 'agent', text: detail};
  return {to: 'form', text: status === 404 && detail === 'No such file' ? 'The dashboard of this conversation is not there any more.' : detail};
}
