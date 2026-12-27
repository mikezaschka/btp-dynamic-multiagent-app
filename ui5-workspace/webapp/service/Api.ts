/** All requests keep the existing same-origin APIs and server authorization. */
export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export async function request<T = any>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const headers: Record<string, string> = {'X-Requested-With': 'XMLHttpRequest'};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, {method, headers, credentials: 'same-origin', body: body === undefined ? undefined : JSON.stringify(body)});
  if (!response.ok) await refused(response);
  return response.status === 204 ? undefined as T : response.json();
}
export async function refused(response: Response): Promise<never> {
  let detail = response.status === 401 ? 'Your session expired. Reload to sign in again.' : `Request failed (${response.status}).`;
  try {
    const data = await response.json();
    if (typeof data.detail === 'string') detail = data.detail;
    if (Array.isArray(data.detail)) detail = data.detail.map((e: any) => `${e.loc?.slice(1).join('.') || 'Form'}: ${e.msg}`).join('\n');
  } catch { /* Keep the fixed message if a proxy returned HTML. */ }
  throw new ApiError(response.status, detail);
}
export type StreamEvent = {type: string; data: any};
export function createParser(onEvent: (event: StreamEvent) => void) {
  let buffer = '', type = '', data: string[] = [];
  const dispatch = () => {
    if (data.length) onEvent({type: type || 'message', data: JSON.parse(data.join('\n'))});
    type = ''; data = [];
  };
  const line = (value: string) => {
    value = value.replace(/\r$/, '');
    if (!value) dispatch();
    else if (value.startsWith('event:')) type = value.slice(6).trim();
    else if (value.startsWith('data:')) data.push(value.slice(5).replace(/^ /, ''));
  };
  return {
    push(chunk: string) { buffer += chunk; let pos; while ((pos = buffer.indexOf('\n')) >= 0) { line(buffer.slice(0, pos)); buffer = buffer.slice(pos + 1); } },
    end() { if (buffer) line(buffer); dispatch(); }
  };
}
export async function sendTurn(id: string, text: string, files: File[], onEvent: (event: StreamEvent) => void, signal: AbortSignal) {
  const body = new FormData(); body.append('text', text);
  files.forEach(file => body.append('files', file, file.name));
  const res = await fetch(`/chat/api/conversations/${encodeURIComponent(id)}/messages`, {
    method: 'POST', body, signal, credentials: 'same-origin', headers: {'X-Requested-With': 'XMLHttpRequest', Accept: 'text/event-stream'}
  });
  if (!res.ok) await refused(res);
  await consumeStream(res, onEvent);
}
export async function openStream(path: string, onEvent: (event: StreamEvent) => void, signal: AbortSignal, onOpen?: () => void) {
  const res = await fetch(path, {signal, credentials: 'same-origin', headers: {'X-Requested-With': 'XMLHttpRequest', Accept: 'text/event-stream'}});
  if (!res.ok) await refused(res);
  onOpen?.();
  await consumeStream(res, onEvent);
}
export function reattach(id: string, onEvent: (event: StreamEvent) => void, signal: AbortSignal) {
  return openStream(`/chat/api/conversations/${encodeURIComponent(id)}/stream`, onEvent, signal);
}
export async function postForm<T = any>(path: string, text: string, files: File[]): Promise<T> {
  const body = new FormData(); body.append('text', text);
  files.forEach(file => body.append('files', file, file.name));
  const res = await fetch(path, {method: 'POST', body, credentials: 'same-origin', headers: {'X-Requested-With': 'XMLHttpRequest'}});
  if (!res.ok) await refused(res);
  return res.json();
}
async function consumeStream(res: Response, onEvent: (event: StreamEvent) => void) {
  if (!res.body) throw new Error('The server did not return a stream.');
  const reader = res.body.getReader(), decoder = new TextDecoder(), parser = createParser(onEvent);
  try {
    for (;;) { const {value, done} = await reader.read(); if (done) break; parser.push(decoder.decode(value, {stream: true})); }
    parser.push(decoder.decode()); parser.end();
  } finally { reader.releaseLock(); }
}
