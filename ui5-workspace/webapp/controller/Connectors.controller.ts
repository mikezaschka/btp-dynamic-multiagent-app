import Controller from 'sap/ui/core/mvc/Controller';
import JSONModel from 'sap/ui/model/json/JSONModel';
import Event from 'sap/ui/base/Event';
import Control from 'sap/ui/core/Control';
import { toast } from '@cinque/ui/dist/toast';
import { ApiError, request } from '../service/Api';
import { listConnectors, signIn, type ConnectorList } from '../service/SignIn';
import { BLOCKED, disconnectText, inUse, rowViews, TIMEOUT, WAITING, wantsSignIn, type Connector, type Note } from '../model/connectors';

const API = '/chat/api/my/connectors';

/**
 * The accounts and tools the reader lets their agents use. The administrator
 * decides what is offered, the server checks every call; this controller holds
 * the part of the model under /connectors.
 *
 * @namespace agent.workspace.controller
 */
export default class Connectors extends Controller {
  private items: Connector[] = [];
  private limit = 10;
  private busy = new Set<string>();
  private notes = new Map<string, Note>();
  private active = false;
  private version = 0;
  private asked = '';
  private expired = false;
  /** A sign-in may have ended in another tab. */
  private back = () => { if (this.active && !document.hidden) void this.load(); };

  private set(path: string, value: any) { (this.getOwnerComponent()!.getModel() as JSONModel).setProperty(`/connectors/${path}`, value); }
  private id(event: Event): string { return (event.getSource() as Control).getBindingContext()!.getProperty('id'); }
  private item(id: string) { return this.items.find(c => c.id === id); }

  onInit(): void { window.addEventListener('focus', this.back); document.addEventListener('visibilitychange', this.back); }
  onExit(): void { window.removeEventListener('focus', this.back); document.removeEventListener('visibilitychange', this.back); }

  async open(): Promise<void> { this.active = true; await this.load(); }
  leave(): void { this.active = false; this.asked = ''; this.set('ask', {open: false, title: '', text: ''}); }

  private async load() {
    const version = ++this.version;
    try { const list = await listConnectors(); if (version === this.version) { this.take(list); this.set('error', ''); } }
    catch (e) { if (version === this.version) this.refused(e, 'The connectors could not be loaded.'); }
  }

  private take(list: ConnectorList) {
    this.items = list.connectors; this.limit = list.limits.enabled;
    // A word about a sign-in must not outlive the need for it.
    for (const c of this.items) if (!wantsSignIn(c.status) && !this.busy.has(c.id)) this.notes.delete(c.id);
    this.set('loaded', true); this.show();
  }
  private show() {
    this.set('rows', rowViews(this.items, this.limit, this.busy, this.notes));
    this.set('count', this.items.length ? `${inUse(this.items)} of ${this.limit} in use` : '');
  }
  private refused(e: unknown, text: string) {
    if (e instanceof ApiError && e.status === 401) { this.expired = true; this.set('expired', true); }
    this.set('error', e instanceof ApiError && e.status < 500 ? e.message : text);
  }

  onRetry(): void { if (this.expired) window.location.reload(); else void this.load(); }

  onSwitch(event: Event): void { void this.use(this.id(event), (event.getSource() as any).getChecked()); }
  onRemove(event: Event): void { void this.use(this.id(event), false); }

  private async use(id: string, on: boolean) {
    if (this.busy.has(id)) return;
    const gone = this.item(id)?.status === 'unavailable';
    // The switch shows what the reader chose while the server is asked.
    this.items = this.items.map(c => c.id === id && !gone ? {...c, enabled: on} : c);
    this.busy.add(id); this.notes.delete(id); this.show();
    try {
      const answer = await request<Connector>(`${API}/${encodeURIComponent(id)}`, 'PUT', {enabled: on});
      this.items = gone ? this.items.filter(c => c.id !== id) : this.items.map(c => c.id === id ? answer : c);
      if (gone) toast('Connector removed.');
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) this.refused(e, '');
      this.items = this.items.map(c => c.id === id && !gone ? {...c, enabled: !on} : c);
      this.notes.set(id, {text: e instanceof ApiError && e.status < 500 ? e.message : 'The change could not be saved. Try again.', bad: true});
    } finally { this.busy.delete(id); this.show(); }
  }

  onSignIn(event: Event): void {
    const id = this.id(event), name = this.item(id)?.name;
    const opened = signIn(id, (how, list) => {
      this.notes.delete(id);
      if (how === 'connected') toast.success(`${name} is connected.`);
      else if (how === 'timeout') this.notes.set(id, {text: TIMEOUT, bad: true});
      if (list) this.take(list); else this.show();
    });
    this.notes.set(id, opened ? {text: WAITING} : {text: BLOCKED, bad: true}); this.show();
  }

  onDisconnect(event: Event): void {
    const item = this.item(this.id(event)); if (!item) return;
    this.asked = item.id;
    this.set('ask', {open: true, title: `Disconnect ${item.name}?`, text: disconnectText(item, this.items)});
  }
  onAskClose(): void { this.asked = ''; this.set('ask/open', false); }
  async onAskOk(): Promise<void> {
    const id = this.asked; this.onAskClose();
    if (!id || this.busy.has(id)) return;
    this.busy.add(id); this.notes.delete(id); this.show();
    let failed: Note | undefined;
    try { await request(`${API}/${encodeURIComponent(id)}/sign-in`, 'DELETE'); toast('Disconnected.'); }
    catch (e) { failed = {text: e instanceof ApiError && e.status < 500 ? e.message : 'The connector could not be disconnected. Try again.', bad: true}; }
    this.busy.delete(id);
    await this.load();
    if (failed) { this.notes.set(id, failed); this.show(); }
    // The button that asked is gone: the focus goes to the switch of the same connector.
    setTimeout(() => {
      if (document.activeElement !== document.body) return;
      const card = (this.byId('rows') as any).getContent().find((c: Control) => c.getBindingContext()!.getProperty('id') === id) as Control | undefined;
      (card?.getDomRef()?.querySelector('cq-switch') as HTMLElement | null)?.focus();
    }, 100);
  }
}
