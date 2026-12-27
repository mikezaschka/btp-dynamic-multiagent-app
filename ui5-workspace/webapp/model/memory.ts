/**
 * What the agents remember about the reader: the wording of a memory and of a
 * note, and the checks before a note is sent. Pure functions, no HTTP and no
 * DOM. The rules are those of agents/webchat/memory_store.py, which stays the
 * judge: a title is counted in UTF-16 units, a note in code points, and
 * nothing is trimmed or cut here.
 */
export interface NoteBrief { id: string; title: string; summary: string; updated_at: string; updated_by: string }
export interface Note extends NoteBrief { scope: string; content: string }
export interface Scope { scope: string; kind: string; name: string | null; exists: boolean; active: boolean; notes: NoteBrief[] }
export interface Limits { notes: number; title: number; content: number }
export interface Memory { enabled: boolean; limits: Limits; scopes: Scope[] }

const GONE = 'Agent no longer exists';
const KINDS: Record<string, string> = {admin: 'Shared agent', mine: 'Your agent'};
const number = (n: number) => n.toLocaleString('en-US');

export const scopeTitle = (s: Pick<Scope, 'kind' | 'name'>) => s.kind === 'shared' ? 'About me' : s.name || (s.kind === 'orchestrator' ? 'Orchestrator' : GONE);
export const writtenBy = (by: string) => by === 'user' ? 'Written by you' : 'Saved by the agent';

export function scopeView(s: Scope, limits: Limits) {
  const shared = s.kind === 'shared', full = s.notes.length >= limits.notes, open = shared || (s.exists && s.active), title = scopeTitle(s);
  return {scope: s.scope, title, kind: KINDS[s.kind] || '', count: `${number(s.notes.length)} of ${number(limits.notes)}`,
    about: shared ? 'Every agent reads these notes.' : !s.exists ? `${title === GONE ? '' : `${GONE}. `}No agent reads these notes any more.`
      : !s.active ? 'This agent does not use its memory at the moment. You can still read, change and delete these notes.' : 'Only this agent reads these notes.',
    may: open && !full, hint: open && full ? 'This memory is full. Delete a note to add another.' : '',
    notes: s.notes.map(n => ({id: n.id, title: n.title || 'Untitled note', summary: n.summary, by: writtenBy(n.updated_by), at: n.updated_at})), some: s.notes.length > 0};
}

/** Every note of the reader, in all memories. */
export const total = (memory: Memory) => memory.scopes.reduce((n, s) => n + s.notes.length, 0);

const LONE = '[\\uD800-\\uDBFF](?![\\uDC00-\\uDFFF])|(?<![\\uD800-\\uDBFF])[\\uDC00-\\uDFFF]';
const TITLE_BAD = new RegExp(`[\\u0000-\\u001F\\u007F-\\u009F\\u2028\\u2029]|${LONE}`);
const CONTENT_BAD = new RegExp(`[\\u0000-\\u0008\\u000B-\\u001F\\u007F-\\u009F]|${LONE}`);

export function checkTitle(title: string, limit: number): string {
  if (!title.trim()) return 'Enter a title.';
  if (title.length > limit) return `Use at most ${number(limit)} characters.`;
  return TITLE_BAD.test(title) ? 'Remove the control characters from the title.' : '';
}
export function checkContent(content: string, limit: number): string {
  if (!content.trim()) return 'Enter the note.';
  if ([...content].length > limit) return `Use at most ${number(limit)} characters.`;
  return CONTENT_BAD.test(content) ? 'Remove the control characters from the note.' : '';
}
export const lengthText = (text: string, limit: number) => `${number([...text].length)} of ${number(limit)} characters`;

/** A refused save: a 422 that names a field goes to that field. */
export function failure(status: number, detail: string): {to: 'title' | 'content' | 'form'; text: string} {
  const field = status === 422 ? (['title', 'content'] as const).find(f => detail.startsWith(`${f}:`)) : undefined;
  return field ? {to: field, text: detail.slice(field.length + 1).trim()} : {to: 'form', text: detail};
}

/** What an answer says about a note an agent saved or deleted. A save to "About me" reaches every agent, so it says so. */
export function lineView(part: any) {
  if (part?.type !== 'memory' || !['saved', 'deleted'].includes(part.action)) return null;
  const saved = part.action === 'saved', title = String(part.title || 'a note');
  return {lead: !saved ? 'Removed from memory:' : part.scope === 'shared' ? 'Remembered for all your agents:' : 'Remembered:', title,
    href: saved && part.note_id ? `#/memory/${encodeURIComponent(part.note_id)}` : ''};
}
