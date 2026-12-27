import { ApiError, openStream, type StreamEvent } from './Api';
import { reconnectDelay } from '../model/channels';

type Listener = {
  /** A connection stands. `again`: something may have been missed since the last one. */
  opened(again: boolean): void;
  event(event: StreamEvent): void;
  /** The server refused for good: no longer a member, or the session ended. */
  refused(error: ApiError): void;
};
const IDLE = 600000;
/** A connection that lasted this long worked: the next wait starts small again. */
const STABLE = 10000;

/**
 * The live stream of one channel. The server ends it after half an hour, so it
 * is opened again and again; while nobody looks at the page (hidden, or no
 * input for ten minutes) it is closed, like every other background request
 * here: an unattended tab must not keep the session alive.
 */
export default class ChannelStream {
  private call?: AbortController;
  private wait?: ReturnType<typeof setTimeout>;
  private rest?: ReturnType<typeof setTimeout>;
  private attempt = 0;
  private opened = false;
  private ended = false;
  private input = () => { this.arm(); if (!this.call && !this.wait) this.connect(); };
  private shown = () => { if (document.hidden) this.pause(); else this.input(); };

  constructor(private id: string, private listener: Listener) {
    for (const type of ['pointerdown', 'keydown'] as const) document.addEventListener(type, this.input, true);
    document.addEventListener('visibilitychange', this.shown);
    if (!document.hidden) this.input();
  }

  stop(): void {
    this.ended = true; this.pause();
    for (const type of ['pointerdown', 'keydown'] as const) document.removeEventListener(type, this.input, true);
    document.removeEventListener('visibilitychange', this.shown);
  }

  private arm() { clearTimeout(this.rest); this.rest = setTimeout(() => this.pause(), IDLE); }
  private pause() {
    clearTimeout(this.rest); clearTimeout(this.wait); this.wait = undefined;
    this.call?.abort(); this.call = undefined;
  }

  private async connect() {
    const call = this.call = new AbortController();
    let since = 0;
    try {
      await openStream(`/chat/api/channels/${encodeURIComponent(this.id)}/stream`, event => { if (!call.signal.aborted) this.listener.event(event); }, call.signal, () => {
        since = Date.now();
        const again = this.opened; this.opened = true;
        this.listener.opened(again);
      });
    } catch (e) {
      if (call.signal.aborted) return;
      if (e instanceof ApiError && [401, 403, 404].includes(e.status)) { this.stop(); this.listener.refused(e); return; }
    }
    if (call.signal.aborted || this.ended) return;
    this.call = undefined;
    if (since && Date.now() - since > STABLE) this.attempt = 0;
    this.wait = setTimeout(() => { this.wait = undefined; if (!this.ended) void this.connect(); }, reconnectDelay(this.attempt++));
  }
}
