/**
 * The wording and the checks of the inbox: what waits for a person's decision.
 * Pure functions, no HTTP and no DOM. The checks mirror the server
 * (agents/workflow_approval_routes.py, agents/step_input.py) and add none: the
 * server stays the judge. Lengths count code points, as the server does.
 */
export type Decision = 'approve' | 'reject' | 'answer';
export type InboxTab = 'waiting' | 'decided';

/** One row of `GET /inbox/api/items`. */
export interface InboxItem {
  id: string; kind: string; title: string; workflow_name: string | null; item_title: string | null; status: string;
  created_at: string | null; expires_at: string | null; decided_by: string | null; decided_by_name?: string | null;
  decided_at: string | null; resume_status: string | null;
}
/** `GET /inbox/api/items/{id}` and the answer to a decision. */
export interface InboxDetail extends InboxItem { text: string; question: string | null; note: string | null; answer: string | null }

export const LIMITS = {note: 2000, answer: 20000};

const isInput = (item: Pick<InboxItem, 'kind'>) => item.kind === 'input';
export const kindLabel = (kind: string) => kind === 'input' ? 'Question' : kind === 'approval' ? 'Approval' : 'Request';

/** An answered question is stored as `approved`, a declined one as `rejected`. */
export function statusLabel(item: Pick<InboxItem, 'kind' | 'status'>): string {
  switch (item.status) {
    case 'waiting': return 'Waiting';
    case 'approved': return isInput(item) ? 'Answered' : 'Approved';
    case 'rejected': return isInput(item) ? 'Declined' : 'Rejected';
    case 'expired': return 'Expired';
    default: return 'Unknown';
  }
}
export function statusVariant(status: string): string {
  return ({waiting: 'information', approved: 'positive', rejected: 'negative', expired: 'critical'} as Record<string, string>)[status] || 'neutral';
}

/** The workflow and the item it is about; the main line of a workflow has no item. */
export function where(item: Pick<InboxItem, 'workflow_name' | 'item_title'>): string {
  return [item.workflow_name, item.item_title].filter(Boolean).join(' · ');
}

const dayNumber = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
/** "Today, 10:25 AM", on the reader's own calendar and clock. */
export function when(iso: string | null | undefined, now: Date): string {
  const at = new Date(iso || '');
  if (!iso || Number.isNaN(at.getTime())) return '';
  const days = dayNumber(at) - dayNumber(now);
  const near = ({'0': 'Today', '1': 'Tomorrow', '-1': 'Yesterday'} as Record<string, string>)[String(days)];
  const day = near || at.toLocaleDateString('en-US', {weekday: 'short', month: 'short', day: 'numeric', ...(at.getFullYear() === now.getFullYear() ? {} : {year: 'numeric'})});
  return `${day}, ${at.toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit'})}`;
}

/** "Name (user id)" when the server stored a name, else the user id alone. */
export function decider(item: Pick<InboxItem, 'decided_by' | 'decided_by_name'>): string {
  const id = item.decided_by || '', name = (item.decided_by_name || '').trim();
  return id && name ? `${name} (${id})` : id || name;
}

export function rowView(item: InboxItem) {
  const decided = item.status !== 'waiting';
  return {id: item.id, title: item.title, where: where(item), at: (decided ? item.decided_at : item.created_at) || '',
    icon: isInput(item) ? 'message-circle' : 'shield-check', status: decided ? statusLabel(item) : kindLabel(item.kind),
    variant: decided ? statusVariant(item.status) : 'information'};
}

/** What a question received after the question itself, or the whole text of an approval. */
export function received(item: Pick<InboxDetail, 'kind' | 'text' | 'question'>): string {
  const text = item.text || '', question = item.question || '';
  return isInput(item) && question && text.startsWith(question) ? text.slice(question.length).trim() : text;
}

export function detailView(item: InboxDetail, now: Date) {
  const waiting = item.status === 'waiting';
  const past = !!item.expires_at && Date.parse(item.expires_at) <= now.getTime();
  const facts = [
    {label: 'Workflow', value: item.workflow_name || ''},
    {label: 'Item', value: item.item_title || ''},
    {label: 'Waiting since', value: when(item.created_at, now)},
    ...(waiting ? [{label: past ? 'Expired' : 'Expires', value: item.expires_at ? when(item.expires_at, now) : 'Never'}] : [
      {label: 'Decided by', value: decider(item)},
      {label: item.status === 'expired' ? 'Expired' : 'Decided', value: when(item.decided_at, now)}])
  ].filter(f => f.value);
  return {id: item.id, title: item.title, waiting, input: isInput(item), kind: kindLabel(item.kind), status: statusLabel(item),
    variant: statusVariant(item.status), facts, question: isInput(item) ? item.question || '' : '', received: received(item),
    note: item.note || '', answer: item.answer || ''};
}

const codePoints = (s: string) => [...s].length;
// Control characters other than line feed and tab, and lone surrogates.
const NOTE_BAD = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]|\p{Cs}/u;
// ... and format characters, line and paragraph separators.
const ANSWER_BAD = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]|\p{Cs}|\p{Cf}|\p{Zl}|\p{Zp}/u;

/** '' when the note may be sent. A blank note is no note. */
export function checkNote(note: string): string {
  if (!note.trim()) return '';
  if (codePoints(note) > LIMITS.note) return 'Use at most 2,000 characters.';
  return NOTE_BAD.test(note) ? 'Remove the control characters from the note.' : '';
}
/** The answer is trimmed first: the server refuses blanks at its edges and never trims. */
export function checkAnswer(answer: string): string {
  const text = answer.trim();
  if (!text) return 'Enter an answer.';
  if (codePoints(text) > LIMITS.answer) return 'Use at most 20,000 characters.';
  return ANSWER_BAD.test(text) ? 'Remove the control or invisible characters from the answer.' : '';
}

/** Exactly `{decision, note?, answer?}`: no blank note, an answer only with `answer`. */
export function decisionBody(decision: Decision, draft: {note: string; answer: string}) {
  return {decision, ...(draft.note.trim() ? {note: draft.note} : {}), ...(decision === 'answer' ? {answer: draft.answer.trim()} : {})};
}

export type Failure = {to: 'session' | 'reread' | 'note' | 'answer' | 'form'; text: string};
/**
 * Where a refused decision is shown. 409 and 404: decided elsewhere, expired or
 * gone, so the item is read again. A 422 that names a field goes to that field.
 */
export function failure(status: number, detail: string): Failure {
  if (status === 401) return {to: 'session', text: detail};
  if (status === 409 || status === 404) return {to: 'reread', text: detail};
  const field = status === 422 ? (['note', 'answer'] as const).find(f => detail.startsWith(`${f}:`)) : undefined;
  return field ? {to: field, text: detail.slice(field.length + 1).trim()} : {to: 'form', text: detail};
}

export function done(decision: Decision, input: boolean): string {
  return decision === 'approve' ? 'Approved. The workflow continues.' : decision === 'answer' ? 'Answer sent. The workflow continues.' : input ? 'Declined.' : 'Rejected.';
}

/** The item that took the place of the decided one, the last one at the end of the list, '' when nothing is left. */
export function nextSelection(before: string[], decided: string, after: string[]): string {
  const rest = after.filter(id => id !== decided);
  return rest.length ? rest[Math.min(Math.max(before.indexOf(decided), 0), rest.length - 1)] : '';
}
