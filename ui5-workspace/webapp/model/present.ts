/**
 * What the views show, made from what the APIs answer. Pure functions: no
 * model, no DOM. Nothing here invents a value the API did not give.
 */
export type Step = {id: string; kind: 'agent' | 'tool'; label: string; state: string; indent: string; caption: string; input: string; output: string};
type Fact = {label: string; value: string};

const DAY = 86400000;
const number = (value: unknown) => Number(value || 0).toLocaleString('en-US');

export function greeting(now: Date): string {
  const hour = now.getHours();
  return `${hour >= 5 && hour < 12 ? 'Good morning' : hour >= 12 && hour < 18 ? 'Good afternoon' : 'Good evening'}. What's next?`;
}

function startOfDay(now: Date): number { return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime(); }

/** The conversations by when they were last used, as the original chat groups them. */
export function groupConversations(conversations: any[], open: Record<string, boolean>, now: Date) {
  const today = startOfDay(now);
  const buckets: [string, string, any[]][] = [['today', 'Today', []], ['yesterday', 'Yesterday', []], ['week', 'Previous 7 days', []], ['older', 'Older', []]];
  for (const c of conversations) {
    const at = Date.parse(c.updated_at || '') || 0;
    buckets[at >= today ? 0 : at >= today - DAY ? 1 : at >= today - 7 * DAY ? 2 : 3][2].push(c);
  }
  return buckets.filter(b => b[2].length).map(([key, label, items]) => ({key, label, items, open: open[key] !== false}));
}

/** "Today, 11:49 PM" over a question: for the first one, and after a pause of an hour. */
export function timeLabel(created: string, previous: string | undefined, now: Date): string {
  const at = Date.parse(created);
  if (!Number.isFinite(at)) return '';
  if (previous && at - Date.parse(previous) < 3600000) return '';
  const date = new Date(at), today = startOfDay(now);
  const time = date.toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit'});
  const day = at >= today ? 'Today' : at >= today - DAY ? 'Yesterday'
    : date.toLocaleDateString('en-US', {month: 'long', day: 'numeric', ...(date.getFullYear() === now.getFullYear() ? {} : {year: 'numeric'})});
  return `${day}, ${time}`;
}

/** "Today" over the first message of a day. */
export function dayLabel(created: string, previous: string | undefined, now: Date): string {
  const at = new Date(created);
  if (!Number.isFinite(at.getTime()) || (previous && startOfDay(new Date(previous)) === startOfDay(at))) return '';
  const today = startOfDay(now), time = at.getTime();
  return time >= today ? 'Today' : time >= today - DAY ? 'Yesterday'
    : at.toLocaleDateString('en-US', {month: 'long', day: 'numeric', ...(at.getFullYear() === now.getFullYear() ? {} : {year: 'numeric'})});
}

export function duration(ms: unknown): string {
  const value = Number(ms);
  if (!Number.isFinite(value) || value < 0) return '';
  if (value < 1000) return 'under 1s';
  const seconds = Math.round(value / 1000);
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

export function modelLabel(models: any[], name: string): string {
  return (models || []).find(m => m.name === name)?.label || name || 'Default model';
}

function pretty(value: unknown): string {
  if (value == null || value === '') return '';
  if (typeof value === 'string') return value;
  try { const text = JSON.stringify(value, null, 2); return text === '{}' ? '' : text; } catch { return String(value); }
}

/** The tools an answer used and the agents it asked, in the order they started. */
export function steps(parts: any[]): Step[] {
  const activities = parts.filter(p => p.type === 'tool' || p.type === 'agent');
  const byId = new Map(activities.map(a => [a.id, a]));
  const depth = (a: any) => {
    let n = 0, parent = a.agent_id || a.parent; const seen = new Set();
    while (parent && byId.has(parent) && !seen.has(parent) && n < 6) { seen.add(parent); n++; parent = byId.get(parent).parent; }
    return n;
  };
  return activities.map((p, index) => {
    const agent = p.type === 'agent', level = depth(p);
    const state = p.status === 'running' ? 'running' : ['error', 'failed'].includes(p.status) || p.ok === false ? 'failed' : p.status === 'canceled' ? 'skipped' : 'done';
    const tokens = p.usage?.total_tokens ? `${number(p.usage.total_tokens)} tokens` : '';
    return {id: String(p.id ?? index), kind: agent ? 'agent' : 'tool',
      label: agent ? `Asked ${p.agent || p.name || 'an agent'}` : String(p.name || 'Tool'),
      state, indent: level ? `margin-inline-start: ${level * 1.25}rem` : '',
      caption: [agent ? 'Agent' : 'Tool', duration(p.duration_ms), tokens].filter(Boolean).join(' · '),
      input: agent ? pretty(p.prompt) : pretty(p.args), output: pretty(p.output)};
  });
}

export function workedLabel(status: string, usage: any, count: number): string {
  const time = duration(usage?.duration_ms);
  const head = ['error', 'failed'].includes(status) ? 'Failed' : status === 'canceled' ? 'Stopped' : 'Worked';
  if (!time && !count) return status === 'canceled' || ['error', 'failed'].includes(status) ? head : '';
  return [time ? `${head} for ${time}` : head, count ? `${count} step${count === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ');
}

export function usageRows(u: any): Fact[] {
  if (!u) return [];
  const rows: [string, string][] = [
    ['Model', String(u.model || '')],
    ['Input', u.input_tokens != null ? `${number(u.input_tokens)} tokens` : ''],
    ['Output', u.output_tokens != null ? `${number(u.output_tokens)} tokens` : ''],
    ['Cached', u.cache_read_tokens ? `${number(u.cache_read_tokens)} tokens` : ''],
    ['Total', u.total_tokens ? `${number(u.total_tokens)} tokens` : ''],
    ['Turns', u.turns ? number(u.turns) : ''],
    ['Requests', u.requests ? number(u.requests) : ''],
    ['Tool calls', u.tool_calls ? number(u.tool_calls) : ''],
    ['Duration', duration(u.duration_ms)],
    ['Note', String(u.model || '').startsWith('claude-code:') ? 'Token counts are estimated' : '']
  ];
  return rows.filter(r => r[1]).map(([label, value]) => ({label, value}));
}

const KINDS: [RegExp, string, string][] = [
  [/dashboard/, 'Dashboard', 'layout-dashboard'],
  [/spreadsheet|excel|csv/, 'Spreadsheet', 'file-spreadsheet'],
  [/wordprocessing|msword/, 'Word document', 'file-text'],
  [/pdf/, 'PDF', 'file-text'],
  [/^image\//, 'Image', 'photo'],
  [/json|javascript|xml|html/, 'Code', 'file-code'],
  [/^text\//, 'Text', 'file-text']
];

export function fileView(f: any) {
  const id = f.id || f.file_id, type = String(f.media_type || '');
  const [, kind, icon] = KINDS.find(k => k[0].test(type)) || [null, 'File', 'file-text'];
  const size = Number(f.size) > 0 ? (f.size < 1024 * 1024 ? `${Math.max(1, Math.round(f.size / 1024))} KB` : `${(f.size / 1048576).toFixed(1)} MB`) : '';
  return {...f, id, icon, kindLabel: [kind, size].filter(Boolean).join(' · '), url: `/chat/api/files/${encodeURIComponent(id)}`};
}

const TOOL_KINDS: Record<string, [string, string]> = {
  document: ['Document tool', 'file-text'], deep: ['Planning tool', 'brain'], memory: ['Memory', 'brain'], delegate: ['Agent', 'robot'],
  connector: ['Connector', 'plug-connected'], data_catalog: ['Data catalogue', 'book-2']
};

/** The context of the next turn. An unknown window is unknown, never zero. */
export function contextView(data: any) {
  if (!data) return {known: false, used: 0, max: 0, windowText: '', facts: [], instructions: {visible: false, text: '', skills: []}, attachments: [], tools: [], usage: []};
  const estimate = Math.max(0, Number(data.history?.estimated_tokens) || 0);
  const window = data.model?.context_window;
  const raw = typeof window === 'number' ? window : window?.input || window?.total;
  const max = Number.isFinite(raw) && raw > 0 ? raw : 0;
  const windowText = `Estimated ${number(estimate)} tokens${max ? ' of ' + number(max) : ', window unknown'}`;
  const facts: [string, string][] = [
    ['Agent', String(data.agent?.name || '')],
    ['Model', String(data.model?.id || '')],
    ['Access', data.access === 'advanced' ? 'Advanced' : data.access === 'basic' ? 'Basic' : ''],
    ['Context', windowText],
    ['History', data.history ? `${number(data.history.turns)} turns · ${number(data.history.messages)} messages` : ''],
    ['Measured', data.history?.measured_tokens != null ? `${number(data.history.measured_tokens)} tokens` : '']
  ];
  return {
    known: max > 0, used: estimate, max, windowText,
    facts: facts.filter(f => f[1]).map(([label, value]) => ({label, value})),
    instructions: {visible: !!data.instructions?.visible, text: data.instructions?.text || '',
      skills: (data.instructions?.skills || []).map((s: any) => ({...s, scopeLabel: s.scope === 'mine' ? 'Your skill' : 'Shared skill'}))},
    attachments: (data.history?.attachments || []).map((a: any) => ({...a, included: !a.excluded, busy: false})),
    tools: (data.tools || []).map((t: any) => {
      const [kind, icon] = TOOL_KINDS[t.kind] || [String(t.kind || 'Tool'), 'tool'];
      return {...t, kindLabel: [kind, t.agent].filter(Boolean).join(' · '), icon};
    }),
    usage: usageRows(data.usage)
  };
}
