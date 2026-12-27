import { when } from './inbox';

/**
 * A request of a connector that waits for the reader: a mail, a meeting, a
 * message, an upload, a run of a tool. Pure functions, no HTTP and no DOM.
 * They follow agents/connectors/confirm_cards.py and the classic chat
 * (static/chat/connectors.js). What a card shows is what would be sent: it was
 * written by a model or read from a system, so it is text and never markup.
 */
export type CardDecision = 'confirm' | 'decline';
export interface Card {
  id: string; connector?: {id?: string; name?: string; type?: string; kind?: string}; action?: string; title?: string;
  account?: string | null; fields?: {label: string; value: unknown}[]; body?: string; status: string;
  outcome?: {code: string; message: string} | null; expires_at?: string | null; digest?: string;
}

const TYPES: Record<string, string> = {mcp: 'MCP server', outlook_mail: 'Outlook mail', outlook_calendar: 'Outlook calendar', gmail: 'Gmail',
  agent_tools: 'Shared agent tools', teams: 'Microsoft Teams', sharepoint: 'SharePoint'};

/** What the buttons say, by the server's closed list of actions: confirm, while it runs, decline. */
const SEND = ['Send', 'Sending…', 'Don’t send'] as const;
const POST = ['Post', 'Posting…', 'Don’t post'] as const;
const ACTIONS = new Map<string, readonly [string, string, string]>([
  ['mail_send', SEND], ['mail_send_reply', SEND], ['mail_send_draft', SEND], ['teams_send_chat_message', SEND],
  ['calendar_create_event', ['Create meeting', 'Creating…', 'Don’t create']],
  ['calendar_update_event', ['Change meeting', 'Changing…', 'Don’t change']],
  ['calendar_cancel_event', ['Cancel meeting', 'Cancelling…', 'Keep the meeting']],
  ['run_tool', ['Run', 'Running…', 'Don’t run']],
  ['teams_post_message', POST], ['teams_reply_message', ['Post reply', POST[1], POST[2]]],
  ['files_upload', ['Upload', 'Uploading…', 'Don’t upload']]
]);

export const FAILED = 'Your decision could not be sent. Try again.';

/** The card of a `confirm` part; null for a request that is gone. */
export function cardOf(part: any): Card | null {
  const card = part?.type === 'confirm' ? part.card : null;
  return card && typeof card.id === 'string' && typeof card.status === 'string' ? card : null;
}

/**
 * Of two readings of one request, the later one. A request only moves on, from
 * waiting over sending to an outcome: a replayed stream brings the old card again.
 */
const rank = (card: Card) => card.status === 'pending' ? 0 : card.status === 'sending' ? 1 : 2;
export const later = (known: Card | undefined, next: Card): Card => known && rank(known) > rank(next) ? known : next;

/** Waiting, and still in time. The server says "expired" only when it is asked. */
export function waits(card: Card, now: Date): boolean {
  return card.status === 'pending' && !(card.expires_at && Date.parse(card.expires_at) <= now.getTime());
}

/** Characters that cannot be seen (direction marks, zero widths) are written out: an address must not read other than it is. */
export function visible(text: unknown): string {
  return String(text ?? '').replace(/[\u00AD\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF]/g,
    c => `[U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}]`);
}
function value(v: unknown): string {
  if (Array.isArray(v)) return v.map(value).filter(x => x !== '—').join(', ') || '—';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  return (typeof v === 'string' && v) || typeof v === 'number' ? visible(v) : '—';
}

/** Whose account acts. A shared connector is nobody's own; a removed one has no kind and gets no line. */
function account(card: Card): string {
  if (card.account) return visible(card.account);
  const kind = card.connector?.kind;
  return kind === 'shared' || kind === 'agent_tools' ? 'Shared access (not your account)' : kind ? '—' : '';
}

function state(card: Card, busy: CardDecision | undefined, now: Date): {status: string; variant: string} {
  const action = ACTIONS.get(card.action || '');
  if (busy === 'confirm') return {status: action?.[1] || 'Sending…', variant: 'information'};
  const said = card.outcome?.message || '';
  if (waits(card, now)) {
    if (!action) return {status: 'This request cannot be confirmed. Nothing has been done.', variant: 'critical'};
    const until = when(card.expires_at, now).replace(/^Today, /, '');
    return {status: `Waiting for you${until ? ` until ${until}` : ''}. Nothing has been done yet.`, variant: 'information'};
  }
  switch (card.status) {
    case 'sending': return {status: action?.[1] || 'Sending…', variant: 'information'};
    case 'done': return {status: said || 'Done.', variant: 'positive'};
    case 'declined': return {status: said || 'Declined. Nothing was done.', variant: 'neutral'};
    case 'pending':
    case 'expired': return {status: said || 'Expired: nothing was done. Ask again if you still want it.', variant: 'neutral'};
    case 'failed': return {status: said || 'This was not done.', variant: 'negative'};
    default: return {status: said || 'The outcome is unknown: check before you try again.', variant: 'critical'};
  }
}

export function cardView(card: Card, busy: CardDecision | undefined, error: string, now: Date) {
  const action = ACTIONS.get(card.action || ''), who = account(card), body = card.body || '', length = [...body].length;
  const name = visible(card.connector?.name), type = TYPES[card.connector?.type || ''] || 'Connector';
  return {id: card.id, title: visible(card.title) || 'Request', source: !name ? '' : name === type ? name : `${name} · ${type}`,
    facts: [...(who ? [{label: 'From account', value: who}] : []), ...(card.fields || []).map(f => ({label: f.label || '—', value: value(f.value)}))],
    body, bodyLabel: `Message (${length.toLocaleString('en-US')} ${length === 1 ? 'character' : 'characters'})`,
    ...state(card, busy, now), error, busy: !!busy, open: waits(card, now) || !!busy,
    confirm: action?.[0] || '', decline: action?.[2] || SEND[2]};
}
