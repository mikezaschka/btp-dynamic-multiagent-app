/**
 * Calls `tick` every `interval` while the page is visible and in use: there was
 * pointer or key input in the last ten minutes. An open tab nobody looks at
 * must not keep the session of the approuter alive. A chain that stopped
 * starts again with one call on the next input, or when the page is shown.
 */
export default class Beat {
  private timer?: ReturnType<typeof setTimeout>;
  private last = Date.now();
  private running = false;
  private off: (() => void)[] = [];

  constructor(private tick: () => Promise<void>, private interval = 15000, private idle = 600000) {
    const input = () => { this.last = Date.now(); this.resume(); };
    const shown = () => { if (document.hidden) this.clear(); else this.resume(); };
    for (const type of ['pointerdown', 'keydown'] as const) {
      document.addEventListener(type, input, true); this.off.push(() => document.removeEventListener(type, input, true));
    }
    document.addEventListener('visibilitychange', shown); this.off.push(() => document.removeEventListener('visibilitychange', shown));
    this.arm();
  }

  stop(): void { this.clear(); this.off.forEach(f => f()); this.off = []; this.idle = 0; }

  private may() { return !document.hidden && Date.now() - this.last < this.idle; }
  private clear() { clearTimeout(this.timer); this.timer = undefined; }
  private arm() { this.clear(); if (this.may()) this.timer = setTimeout(() => { this.timer = undefined; this.resume(); }, this.interval); }
  private resume() {
    if (this.timer || this.running || !this.may()) return;
    this.running = true;
    void this.tick().finally(() => { this.running = false; this.arm(); });
  }
}
