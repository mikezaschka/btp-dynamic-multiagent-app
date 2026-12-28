/**
 * Team channels: several people and agents in one conversation. The rules and
 * texts follow static/chat/channels.js and agents/webchat/channel_rules.py.
 * Pure: no model, no DOM, no request.
 */
import { dayLabel, fileView, steps, workedLabel, type Step } from './present';

export type ChannelRow = {id: string; name: string; owner: string; role: string; unread: number; updated_at: string; members: number; agents: number; status: string};
export type Member = {principal: string; name: string | null; role: string};
export type ChannelAgent = {name: string; description: string; tier: string; channel_safe: boolean; answering: boolean};
export type Channel = {id: string; name: string; owner: string; role: string; access: string; members: Member[]; agents: ChannelAgent[]; invite: {active: boolean}; notice: string};
export type ChannelMessage = {id: string; position: number; role: string; author_kind: string; author: string; author_name: string | null; content: string | null; parts: any[]; status: string; created_at: string; mention_id: string | null; files: any[]};
export type Mention = {id: string; message_id: string; agent: string; requested_by: string; requested_by_name: string | null; depth: number; status: string; error: string | null; parent_mention_id: string | null; handed_off_by: string | null; origin_message_id: string | null};
type Live = {content: string; parts: any[]; error: string};

/** The page of messages the server answers. A full one may have more before it. */
export const PAGE = 200;
/** A gap of more pages than this is not filled: the newest page is read afresh. */
export const CATCH_UP_PAGES = 10;
export const NAME_ERROR = 'Use a name of 1 to 120 characters on one line.';
const OPEN = new Set(['queued', 'awaiting_confirm', 'running']);
const FAILED: Record<string, string> = {
  credential_required: 'The sign-in expired. Mention the agent again.',
  timeout: 'Stopped: it took longer than 10 minutes.',
  model_unavailable: 'The model is not available.',
  interrupted: 'The app was restarted before the answer was complete. Mention the agent again.',
  agent_unavailable: 'The agent is no longer available.'
};

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
export const personName = (m: {name?: string | null; principal: string}) => m.name || m.principal;

/** Counted as the server counts it, in UTF-16 units. */
export function checkName(name: string): string {
  const value = (name || '').trim();
  return !value || value.length > 120 || /[\u0000-\u001f\u007f]/.test(value) ? NAME_ERROR : '';
}

export function rowView(c: ChannelRow) {
  return {id: c.id, name: c.name, at: c.updated_at, unread: c.unread > 99 ? '99+' : c.unread > 0 ? String(c.unread) : '',
    label: c.unread > 0 ? `${c.name}, ${c.unread} unread` : c.name, running: c.status === 'running'};
}
/** The channels whose name holds what is searched for. */
export const matching = (rows: ChannelRow[], query: string) => rows.filter(r => r.name.toLowerCase().includes((query || '').trim().toLowerCase()));
export const unreadTotal = (rows: ChannelRow[]) => rows.reduce((sum, r) => sum + (r.unread > 0 ? r.unread : 0), 0);

/** Who is there, for the two buttons of the head, and what the prompt field offers after an @. */
export function headView(c: Channel) {
  return {name: c.name, people: c.members.map(m => ({principal: m.principal, name: personName(m)})), peopleLabel: `People: ${c.members.map(personName).join(', ')}`,
    agents: c.agents.length ? count(c.agents.length, 'agent', 'agents') : 'No agents', agentCount: String(c.agents.length), agentsLabel: c.agents.length ? `Agents: ${c.agents.map(a => a.name).join(', ')}` : 'Agents: none', noAgents: c.agents.length === 0, owner: c.role === 'owner',
    mentions: c.agents.map(a => ({value: a.name, label: a.name, description: a.answering ? a.description : 'Does not answer while a member lacks advanced access'}))};
}

/** The wait before the n-th new connection: one second, doubled up to half a minute. */
export const reconnectDelay = (n: number) => Math.min(30000, 1000 * 2 ** Math.min(Math.max(n, 0), 5));

/** The token of an invite link, of the server ("…/chat#/join/<token>") or of the workspace. */
export function inviteToken(text: string): string {
  const match = /#\/?join[/=]([^/?#&\s]+)/.exec(text || '');
  try { return match ? decodeURIComponent(match[1]) : ''; } catch { return ''; }
}

/** May the reader stop it: who asked, or the owner, while it is open. */
export const mayStop = (m: Mention, me: string, c: Channel) => OPEN.has(m.status) && (m.requested_by === me || c.role === 'owner');

function mergeById<T extends {id: string}>(list: T[], incoming: T[]): T[] {
  const out = [...list];
  for (const item of incoming) {
    const at = out.findIndex(x => x.id === item.id);
    if (at >= 0) out[at] = {...out[at], ...item}; else out.push(item);
  }
  return out;
}

/** What is known of the open channel, and what one event of its stream changes. */
export class Thread {
  messages: ChannelMessage[] = [];
  mentions: Mention[] = [];
  earlier = false;
  /** The turns that are answering now, by mention: their text is not stored yet. */
  private live = new Map<string, Live>();
  /** The mentions that were open while the reader looked: only their end is reported. */
  private seen = new Set<string>();

  constructor(messages: ChannelMessage[], mentions: Mention[]) {
    this.addMessages(messages); this.addMentions(mentions);
    this.earlier = messages.length >= PAGE;
  }

  first(): number { return this.messages[0]?.position || 0; }
  last(): number { return this.messages.at(-1)?.position || 0; }

  addMessages(incoming: ChannelMessage[]): void {
    this.messages = mergeById(this.messages, incoming).sort((a, b) => a.position - b.position);
    for (const m of incoming) if (m.mention_id && m.status !== 'running') this.live.delete(m.mention_id);
  }
  addEarlier(page: ChannelMessage[]): void { this.addMessages(page); this.earlier = page.length >= PAGE; }
  /** The gap was too long: what was loaded is dropped, so there is no hole. */
  restart(page: ChannelMessage[]): void { this.messages = []; this.addEarlier(page); }
  addMentions(incoming: Mention[]): void {
    this.mentions = mergeById(this.mentions, incoming);
    for (const m of incoming) if (OPEN.has(m.status)) this.seen.add(m.id);
  }
  /** A new connection replays the running turns from their start. */
  replay(): void { this.live.clear(); }
  /** What ended before is said; the next question starts anew. */
  forgetEnded(): void { this.seen = new Set(this.mentions.filter(m => OPEN.has(m.status)).map(m => m.id)); }

  /** Whether the stored messages must be read again: a turn ended and its answer did not come. */
  apply(type: string, d: any): boolean {
    if (type === 'message') { this.addMessages([d]); return false; }
    if (type === 'mention') { this.seen.add(d.id); this.addMentions([d]); return false; }
    const mid = d?.mention_id;
    if (!mid) return false;
    const stored = this.messages.some(m => m.mention_id === mid && m.status !== 'running');
    if (type === 'done') return !stored;
    if (stored) return false;
    let turn = this.live.get(mid);
    if (!turn) this.live.set(mid, turn = {content: '', parts: [], error: ''});
    if (type === 'text') turn.content += d.delta || '';
    else if (type === 'error') turn.error = d.message || '';
    else if (type === 'tool' || type === 'agent' || type === 'usage') {
      const known = turn.parts.find(p => p.type === type && (type === 'usage' || p.id === d.id));
      if (known) Object.assign(known, d); else turn.parts.push({type, ...d});
    } else if (type === 'file' && !turn.parts.some(p => p.type === 'file' && p.file_id === d.file_id)) turn.parts.push({type, ...d});
    return false;
  }

  /** The messages as the view shows them. */
  view(now: Date, agents: string[] = []) {
    let before = '';
    const names = [...new Set([...agents, ...this.mentions.map(m => m.agent)])];
    const known = new Set(this.messages.map(m => m.mention_id));
    const rows = this.messages.map(m => {
      const day = dayLabel(m.created_at, before, now); before = m.created_at;
      const turn = m.status === 'running' && m.mention_id ? this.live.get(m.mention_id) : undefined;
      return this.message(turn ? {...m, content: turn.content, parts: turn.parts} : m, day, names, turn?.error);
    });
    // A turn whose message did not arrive yet stands at the end.
    for (const [mid, turn] of this.live) {
      const mention = this.mentions.find(m => m.id === mid);
      if (known.has(mid) || !mention) continue;
      rows.push(this.message({id: `live-${mid}`, position: 0, role: 'assistant', author_kind: 'agent', author: mention.agent, author_name: mention.agent,
        content: turn.content, parts: turn.parts, status: 'running', created_at: '', mention_id: mid, files: []}, '', names, turn.error));
    }
    return rows;
  }

  private message(m: ChannelMessage, day: string, names: string[], liveError = '') {
    const agent = m.author_kind === 'agent', parts = m.parts || [];
    const all: Step[] = steps(parts), working = agent && m.status === 'running' && !liveError;
    const files = [...(m.files || [])];
    for (const p of parts) if (p.type === 'file' && !files.some(f => f.id === p.file_id)) files.push({...p, id: p.file_id});
    const notes = parts.filter(p => (p.type === 'note' || p.type === 'message') && p.text).map(p => ({text: String(p.text)}));
    const mention = this.mentions.find(x => x.id === m.mention_id);
    const failed = m.status === 'failed' && !notes.length ? FAILED[mention?.error || ''] || 'The answer failed. Mention the agent again.' : '';
    const name = m.author_name || m.author || (agent ? 'Agent' : 'Someone');
    return {id: m.id, agent, day, sent: m.created_at, from: agent ? 'assistant' : 'user', author: name, icon: agent ? 'robot' : '', tag: agent ? 'Agent' : '',
      mentions: names, text: agent ? '' : m.content || '', markdown: agent ? m.content || '' : '',
      working, waiting: working && !m.content ? 'Working…' : '', live: working ? all.slice(-5) : [],
      worked: working || !agent ? '' : workedLabel(m.status, parts.find(p => p.type === 'usage'), all.length),
      stopped: m.status === 'canceled', error: liveError || failed, notes,
      files: files.map(f => ({...fileView(f), url: f.url || ''})).filter(f => f.url)};
  }

  /** Who answers now, who is next, and what ended without an answer. The reader's own confirmations are cards. */
  queue(me: string, c: Channel, busy: Set<string>) {
    const lines: {id: string; text: string; running: boolean; stop: boolean; stopLabel: string; enabled: boolean}[] = [];
    const add = (m: Mention, text: string) => lines.push({id: m.id, text, running: m.status === 'running', stop: mayStop(m, me, c), stopLabel: `Stop ${m.agent}`, enabled: !busy.has(m.id)});
    const who = (m: Mention) => m.requested_by_name || m.requested_by;
    for (const m of this.mentions) {
      const by = m.handed_off_by ? `, asked by ${m.handed_off_by}` : '';
      if (m.status === 'running') add(m, `${m.agent} is answering${by}`);
      else if (m.status === 'queued') add(m, `${m.agent} answers next${by}`);
      else if (m.status === 'awaiting_confirm' && m.requested_by !== me) add(m, `${m.agent} waits until ${who(m)} confirms`);
      else if (m.status === 'declined' && this.seen.has(m.id)) add(m, m.requested_by === me ? `You did not let ${m.agent} run` : `${who(m)} did not let ${m.agent} run`);
      else if (m.status === 'failed' && m.error === 'canceled' && this.seen.has(m.id) && !this.messages.some(x => x.mention_id === m.id)) add(m, `${m.agent} was stopped before it started`);
    }
    return lines;
  }

  /** An agent that would act with the reader's sign-in asks the reader, and nobody else. */
  confirmations(me: string, c: Channel, busy: Set<string>) {
    return this.mentions.filter(m => m.status === 'awaiting_confirm' && m.requested_by === me).map(m => {
      const asked = this.messages.find(x => x.id === m.message_id);
      return {id: m.id, title: `Let ${m.agent} act as you?`,
        source: m.handed_off_by ? `${m.handed_off_by} handed your request on to ${m.agent}.` : '',
        text: `It uses your sign-in and may read and change data. ${c.members.length > 1 ? `All ${c.members.length} members see` : 'Every member sees'} its answer.`,
        asked: asked?.content || '', askedLabel: m.handed_off_by ? `What ${m.handed_off_by} asks for` : 'What you asked', enabled: !busy.has(m.id)};
    });
  }
}

// ---------------------------------------------------------------- people and agents

export function peopleView(c: Channel, me: string) {
  const owner = c.role === 'owner';
  return {
    people: c.members.map(m => ({principal: m.principal, name: personName(m), detail: m.name && m.name !== m.principal ? m.principal : '',
      tag: [m.role === 'owner' ? 'Owner' : '', m.principal === me ? 'You' : ''].filter(Boolean).join(' · '), removable: owner && m.role !== 'owner'})),
    agents: c.agents.map(a => ({name: a.name, detail: a.answering ? a.description || '' : 'Does not answer while a member lacks advanced access.',
      tag: a.tier === 'advanced' ? 'Advanced' : '', removable: owner}))
  };
}
/** The people a search found who are not in the channel yet. */
export function foundView(found: {principal: string; name: string | null; email: string | null}[], c: Channel) {
  return found.filter(u => !c.members.some(m => m.principal === u.principal))
    .map(u => ({key: u.principal, text: personName(u), detail: u.email && u.email !== u.name ? u.email : u.principal}));
}
