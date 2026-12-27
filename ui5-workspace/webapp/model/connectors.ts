/**
 * The connectors an administrator offers to the reader: what a row says, when a
 * sign-in is needed, what a disconnect takes along. Pure functions, no HTTP and
 * no DOM; they follow agents/connectors/signin.py and the classic chat
 * (static/chat/connectors.js).
 */
export interface Connector {
  id: string; slug: string; type: string; name: string; description: string; audience: string; kind: string;
  enabled: boolean; status: string; account: string | null; shares_sign_in: string[];
}
export interface Note { text: string; bad?: boolean }

export const TYPES: Record<string, string> = {mcp: 'MCP server', outlook_mail: 'Outlook mail', outlook_calendar: 'Outlook calendar', gmail: 'Gmail',
  agent_tools: 'Shared agent tools', teams: 'Microsoft Teams', sharepoint: 'SharePoint'};
export const typeLabel = (type: string | undefined) => TYPES[type || ''] || 'Connector';

/** What a sign-in clears. */
const SIGN_IN = ['needs_sign_in', 'sign_in_expired', 'needs_consent'];
export const wantsSignIn = (status: string) => SIGN_IN.includes(status);
export const signInLabel = (status: string) => status === 'needs_sign_in' ? 'Sign in' : 'Sign in again';
export const signInPath = (id: string) => `/chat/api/my/connectors/${encodeURIComponent(id)}/sign-in`;

/** The types that read what the reader and others wrote. */
const CONTENT = ['outlook_mail', 'outlook_calendar', 'gmail', 'teams', 'sharepoint'];
export const readsContent = (type: string | undefined) => !type || CONTENT.includes(type);
export const NOTICE = 'What you connect is read by the AI model. Its content (mail, calendar entries, messages, files) can appear in answers and in the history of the conversation. Nothing is sent, posted or uploaded until you confirm it.';
export const WAITING = 'Waiting for the sign-in window…';
export const BLOCKED = 'The sign-in window was blocked. Allow pop-ups for this site and try again.';
export const TIMEOUT = 'The sign-in did not finish. Try again.';

function state(c: Connector): {status: string; variant: string} {
  switch (c.status) {
    case 'connected': return {status: c.account ? `Connected as ${c.account}` : 'Connected', variant: 'positive'};
    case 'needs_sign_in': return {status: 'Sign-in needed', variant: 'critical'};
    case 'sign_in_expired': return {status: 'Sign-in expired', variant: 'critical'};
    case 'needs_consent': return {status: 'Sign in again to allow what this connector needs', variant: 'critical'};
    case 'single_sign_on': return {status: 'Uses your sign-in to this app', variant: 'positive'};
    case 'shared': return {status: 'Shared access, not your own account', variant: 'information'};
    case 'agent_tools': return {status: 'Tools of a shared agent, with the administrator’s connections', variant: 'information'};
    case 'unavailable': return {status: 'No longer offered to you. Remove it to free its place.', variant: 'critical'};
    default: return {status: 'Not in use', variant: 'neutral'};
  }
}

/** The names of the others one sign-in serves; the server names them by id or by slug. */
function sharing(c: Connector, all: Connector[]): string[] {
  return all.filter(o => o.id !== c.id && (c.shares_sign_in || []).some(s => s === o.id || s === o.slug)).map(o => o.name);
}

export const inUse = (all: Connector[]) => all.filter(c => c.enabled).length;

export function rowViews(all: Connector[], limit: number, busy: Set<string>, notes: Map<string, Note>) {
  const full = inUse(all) >= limit;
  return all.map(c => {
    const gone = c.status === 'unavailable', others = sharing(c, all), note = notes.get(c.id);
    const signIn = c.enabled && c.kind === 'personal' && wantsSignIn(c.status), blocked = !c.enabled && full;
    return {id: c.id, name: c.name || c.slug, type: typeLabel(c.type), description: c.description || '', advanced: c.audience === 'advanced', enabled: c.enabled, gone,
      ...state(c), busy: busy.has(c.id), may: !busy.has(c.id) && !blocked,
      shares: others.length ? `Same sign-in as ${others.join(', ')}` : '',
      hint: blocked ? 'All places are in use. Switch another connector off to use this one.' : signIn && c.status === 'needs_sign_in' && readsContent(c.type) ? NOTICE : '',
      signIn: signIn ? signInLabel(c.status) : '', waiting: note?.text === WAITING,
      disconnect: c.kind === 'personal' && ['connected', 'sign_in_expired', 'needs_consent'].includes(c.status),
      note: note?.text || '', bad: !!note?.bad};
  });
}

/** What the reader is told before a disconnect. */
export function disconnectText(c: Connector, all: Connector[]): string {
  const others = sharing(c, all), names = [c.name, ...others];
  return [others.length ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)} share one sign-in: all of them are disconnected.` : 'Your agents can no longer use it until you sign in again.',
    'Requests that wait for your confirmation expire.',
    ...(c.type === 'mcp' ? ['Shared agents that use the same server with your sign-in lose it too.'] : []),
    'This removes the sign-in from this app only. To withdraw the permission itself, remove the app in the settings of your account.'].join(' ');
}

/** A `connector` part of an answer: an agent could not use a connector without a sign-in. Null when there is nothing to ask (any more). */
export function signInView(part: any, now: {status?: string; here?: boolean; note?: Note} | undefined) {
  if (part?.type !== 'connector' || part.connector_id == null || !wantsSignIn(part.status)) return null;
  const name = part.name || 'A connector', status = now?.status || part.status, connected = !wantsSignIn(status);
  // Signed in since, elsewhere or long ago: the old notice says nothing any more.
  if (connected && !now?.here) return null;
  const text = connected ? `${name} is connected. Send your message again to let the agents use it.` : status === 'sign_in_expired' ? `The sign-in of ${name} has expired.`
    : status === 'needs_consent' ? `${name} needs you to sign in again to allow what it needs.` : `${name} needs a sign-in before the agents can use it.`;
  return {id: String(part.connector_id), name, text, connected, label: connected ? '' : signInLabel(status), waiting: now?.note?.text === WAITING,
    notice: !connected && status === 'needs_sign_in' && readsContent(part.connector_type) ? NOTICE : '', note: now?.note?.text || ''};
}
