/**
 * The reader's own skills: the rows of the list, the checks before one is
 * sent, and where a refusal goes. Pure functions, no HTTP and no DOM. The
 * rules are those of agents/webchat/my_models.py, which stays the judge.
 */
export interface Skill { id: string; name: string; description: string; content: string }
export interface Form { name: string; description: string; content: string }
type Agent = {name: string; skills?: {scope: string; name: string}[]};
type Errors = Partial<Record<keyof Form, string>>;

const NAME = /^[A-Za-z0-9][A-Za-z0-9 _.()-]{0,63}$/;
export const DESCRIPTION_MAX = 300, CONTENT_MAX = 50000;
const NAME_TEXT = 'Use 1 to 64 letters, digits, spaces and . _ - ( ), starting with a letter or digit.';
const TAKEN = 'You already have a skill of this name.';
const number = (n: number) => n.toLocaleString('en-US');
const size = (text: string) => [...text].length;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export const formOf = (s?: Skill): Form => ({name: s?.name || '', description: s?.description || '', content: s?.content || ''});
export const bodyOf = (f: Form): Form => ({name: f.name.trim(), description: f.description.trim(), content: f.content});
export const lengthText = (content: string) => `${number(size(content))} of ${number(CONTENT_MAX)} characters`;

export function check(f: Form, others: string[]): Errors {
  const {name, description, content} = bodyOf(f), errors: Errors = {};
  if (!NAME.test(name)) errors.name = NAME_TEXT; else if (others.some(o => same(o, name))) errors.name = TAKEN;
  if (size(description) > DESCRIPTION_MAX) errors.description = `Use at most ${DESCRIPTION_MAX} characters.`;
  if (!content.trim()) errors.content = 'Write what the agent should know or do.';
  else if (size(content) > CONTENT_MAX) errors.content = `Use at most ${number(CONTENT_MAX)} characters.`;
  return errors;
}

/** The reader's agents that have this skill. */
export const usedBy = (name: string, agents: Agent[]) => agents.filter(a => (a.skills || []).some(s => s.scope === 'mine' && same(s.name, name))).map(a => a.name);
export const usedText = (names: string[]) => names.length ? `Used by ${names.join(', ')}. A change applies to ${names.length === 1 ? 'it' : 'all of them'}.` : 'None of your agents uses it yet.';
export const deleteText = (name: string, names: string[]) => `“${name}” cannot be brought back.${names.length ? ` It is also taken out of ${names.join(', ')}.` : ''}`;

export function rows(mine: Skill[], shared: {name: string; description: string}[], agents: Agent[], query: string) {
  const find = query.trim().toLowerCase();
  return [
    ...mine.map(s => { const n = usedBy(s.name, agents).length; return {...s, scope: 'mine', scopeLabel: 'Mine', used: n ? `${n} agent${n === 1 ? '' : 's'}` : ''}; }),
    ...shared.map(s => ({...s, id: '', content: '', scope: 'admin', scopeLabel: 'Shared', used: ''}))
  ].filter(s => `${s.name} ${s.description || ''}`.toLowerCase().includes(find));
}

/** A refused save goes to the field it is about. */
export function failure(status: number, detail: string): {to: keyof Form | 'form'; text: string} {
  if (status === 409) return {to: 'name', text: TAKEN};
  if (status === 404) return {to: 'form', text: 'This skill was deleted in the meantime. Copy your text to keep it.'};
  const field = status === 422 ? (['name', 'description', 'content'] as const).find(f => detail.startsWith(`${f}:`)) : undefined;
  return field ? {to: field, text: field === 'name' ? NAME_TEXT : 'The server did not accept this text.'} : {to: 'form', text: detail};
}
