import { request } from './Api';
import { signInPath, wantsSignIn, type Connector } from '../model/connectors';

export interface ConnectorList { limits: {enabled: number}; connectors: Connector[] }
export const listConnectors = () => request<ConnectorList>('/chat/api/my/connectors');

const EVERY = 2000, LONGEST = 5 * 60 * 1000;
const running = new Map<string, () => void>();

/**
 * The sign-in of a connector: a window of the provider, and the list read again
 * until the connector is signed in, the window is closed or five minutes are
 * over. Call it inside the click, a browser blocks a window that opens later.
 * False when it was blocked.
 */
export function signIn(id: string, ended: (how: 'connected' | 'closed' | 'timeout', list?: ConnectorList) => void): boolean {
  running.get(id)?.();
  const popup = window.open(signInPath(id), 'connector_signin', 'width=520,height=720');
  if (!popup) return false;
  const started = Date.now();
  let timer: ReturnType<typeof setTimeout>, over = false;
  const stop = () => { over = true; clearTimeout(timer); if (running.get(id) === stop) running.delete(id); };
  const look = async () => {
    // Read after the window was seen closed: a sign-in that ended with it still counts.
    const closed = popup.closed, list = await listConnectors().catch(() => undefined);
    if (over) return;
    const now = list?.connectors.find(c => c.id === id);
    const how = now && !wantsSignIn(now.status) ? 'connected' : closed ? 'closed' : Date.now() - started >= LONGEST ? 'timeout' : '';
    if (how) { stop(); ended(how, list); } else timer = setTimeout(() => void look(), EVERY);
  };
  running.set(id, stop);
  timer = setTimeout(() => void look(), EVERY);
  return true;
}
