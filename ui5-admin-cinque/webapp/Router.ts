import UI5Router from 'sap/ui/core/routing/Router';

/**
 * The router of the console. An address is followed only when the page that is
 * open lets go of it: with unsaved changes the address is put back first and
 * the page asks. This covers links, the browser's Back and typed addresses.
 *
 * @namespace agent.console
 */
export default class Router extends UI5Router {
  /** Set by the component: true when the page holds the address, and has asked. */
  hold?: (next: string) => boolean;
  /** Set by the component: called before another address is opened. */
  leave?: () => void;
  /** Set by the component: opens the settings, which lie over the page that is open. */
  settings?: (tab: string) => void;
  private last = '';
  private started = false;
  private restoring = false;

  parse(hash: string): void {
    if (this.restoring) { this.restoring = false; return; }
    // The settings are no page: their address opens them, and the page under them keeps its own.
    const settings = /^settings(?:\?(.*))?$/.exec(hash);
    if (settings) {
      this.restoring = true;
      this.getHashChanger().replaceHash(this.last, 'Unknown' as any);
      if (!this.started) { this.started = true; super.parse(this.last); }
      this.settings?.(new URLSearchParams(settings[1] || '').get('tab') || '');
      return;
    }
    this.started = true;
    if (hash !== this.last && this.hold?.(hash)) {
      this.restoring = true;
      this.getHashChanger().replaceHash(this.last, 'Unknown' as any);
      return;
    }
    if (hash !== this.last) this.leave?.();
    this.last = hash;
    super.parse(hash);
  }
}
