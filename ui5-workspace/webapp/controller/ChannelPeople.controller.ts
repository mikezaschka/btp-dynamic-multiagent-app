import Controller from 'sap/ui/core/mvc/Controller';
import JSONModel from 'sap/ui/model/json/JSONModel';
import Event from 'sap/ui/base/Event';
import Control from 'sap/ui/core/Control';
import { toast } from '@cinque/ui/dist/toast';
import { ApiError, request } from '../service/Api';
import { checkName, foundView, inviteToken, peopleView, type Channel } from '../model/channels';

type Listener = {changed(channel: Channel): void; gone(text: string): void};
const CLOSED = {open: false, name: '', nameError: '', error: '', busy: false, owner: false, people: [], agents: [], found: [], searching: false, hint: '', offered: [], link: '', linkActive: false};
const HINT = 'Type at least 3 characters of a name or an e-mail address.';

/**
 * Who is in a channel: people, agents and the invite link, in a dialog. Only
 * the owner changes something; the server refuses everybody else. It holds
 * the part of the model under /channels/people.
 *
 * @namespace agent.workspace.controller
 */
export default class ChannelPeople extends Controller {
  private channel?: Channel;
  private me = '';
  private listener?: Listener;
  private action?: () => Promise<void>;
  private searchVersion = 0;

  private model(): JSONModel { return this.getOwnerComponent()!.getModel() as JSONModel; }
  private get(path: string): any { return this.model().getProperty(`/channels/people/${path}`); }
  private set(path: string, value: any) { this.model().setProperty(`/channels/people/${path}`, value); }
  private row(event: Event): any { return (event.getSource() as Control).getBindingContext()!.getObject(); }
  private url(path = ''): string { return `/chat/api/channels/${encodeURIComponent(this.channel!.id)}${path}`; }

  show(channel: Channel, me: string, listener: Listener, part: 'people' | 'agents' = 'people'): void {
    this.me = me; this.listener = listener;
    this.model().setProperty('/channels/people', {...CLOSED, open: true, hint: HINT});
    this.take(channel); this.set('name', channel.name);
    if (channel.role === 'owner') void this.loadAgents();
    // Whoever pressed the agents looks for them, also under a long list of people.
    if (part === 'agents') setTimeout(() => (this.byId('agentsPart') as Control | undefined)?.getDomRef()?.scrollIntoView({block: 'start'}), 300);
  }
  close(): void { this.channel = undefined; this.action = undefined; if (this.get('open')) this.model().setProperty('/channels/people', {...CLOSED}); this.model().setProperty('/channels/ask/open', false); }
  onClose(): void { this.close(); }

  private take(channel: Channel) {
    this.channel = channel;
    const {people, agents} = peopleView(channel, this.me);
    this.set('owner', channel.role === 'owner'); this.set('people', people); this.set('agents', agents); this.set('linkActive', channel.invite.active);
  }

  /** One change. The server answers the channel, or it is read again. */
  private async change(call: () => Promise<any>, own: string, done = ''): Promise<boolean> {
    const id = this.channel?.id;
    if (!id || this.get('busy')) return false;
    this.set('busy', true); this.set('error', '');
    try {
      const answer = await call();
      const channel: Channel = answer?.members ? answer : await request(this.url());
      if (this.channel?.id !== id) return false;
      this.take(channel); this.listener?.changed(channel);
      if (done) toast(done);
      return true;
    } catch (e) {
      if (this.channel?.id === id) this.set('error', e instanceof ApiError && e.status < 500 ? e.message : own);
      return false;
    } finally { this.set('busy', false); }
  }

  // ---------------------------------------------------------------- name

  onNameInput(): void { this.set('nameError', ''); }
  async onRename(): Promise<void> {
    const name = String(this.get('name') || '').trim(), error = checkName(name);
    this.set('nameError', error);
    if (error || name === this.channel?.name) return;
    await this.change(() => request(this.url(), 'PATCH', {name}), 'The channel could not be renamed.', 'Channel renamed.');
  }

  // ---------------------------------------------------------------- people

  async onSearch(event: Event): Promise<void> {
    const q = String((event.getSource() as any).getQuery() || '').trim(), version = ++this.searchVersion;
    if (Array.from(q).length < 3) { this.set('found', []); this.set('hint', HINT); this.set('searching', false); return; }
    this.set('searching', true);
    try {
      const found = foundView(await request(`/chat/api/users?q=${encodeURIComponent(q)}`), this.channel!);
      if (version !== this.searchVersion) return;
      this.set('found', found); this.set('hint', 'Nobody found. A person can be added once they have opened the app.');
    } catch { if (version === this.searchVersion) { this.set('found', []); this.set('hint', 'The search failed. Try again.'); } }
    finally { if (version === this.searchVersion) this.set('searching', false); }
  }
  async onAddPerson(event: Event): Promise<void> {
    const box = event.getSource() as any, principal = box.getValue();
    if (!principal) return;
    await this.change(() => request(this.url('/members'), 'POST', {principal}), 'The person could not be added.');
    box.setValue(''); this.set('found', []); this.set('hint', HINT);
    if (this.channel) void this.loadAgents(); // Who is in it decides on the advanced ones.
  }
  onRemovePerson(event: Event): void {
    const {principal, name} = this.row(event);
    this.ask(`Remove ${name}?`, 'They no longer see the channel and its messages.', 'Remove', async () => {
      await this.change(() => request(this.url(`/members/${encodeURIComponent(principal)}`), 'DELETE'), 'The person could not be removed.');
    });
  }

  // ---------------------------------------------------------------- agents

  private async loadAgents() {
    try {
      const {agents} = await request(`/chat/api/catalog?access=${this.channel!.access}`);
      this.set('all', agents); this.offer();
    } catch { this.set('error', 'The agents could not be loaded.'); }
  }
  private offer() { this.set('offered', (this.get('all') || []).filter((a: any) => !this.channel?.agents.some(x => x.name === a.name)).map((a: any) => ({key: a.name, text: a.name, detail: a.description || ''}))); }
  async onAddAgent(event: Event): Promise<void> {
    const box = event.getSource() as any, name = box.getValue();
    if (!name) return;
    await this.change(() => request(this.url('/agents'), 'POST', {name}), 'The agent could not be added.');
    box.setValue(''); this.offer();
  }
  async onRemoveAgent(event: Event): Promise<void> {
    const {name} = this.row(event);
    await this.change(() => request(this.url(`/agents/${encodeURIComponent(name)}`), 'DELETE'), 'The agent could not be removed.');
    this.offer();
  }

  // ---------------------------------------------------------------- invite link

  async onMakeLink(): Promise<void> {
    let url = '';
    // The server's link opens the original chat; the same token opens the channel here.
    if (await this.change(async () => { url = (await request(this.url('/invite'), 'POST')).url; }, 'The link could not be made.')) {
      this.set('link', `${location.origin}${location.pathname}#/join/${encodeURIComponent(inviteToken(url))}`);
    }
  }
  async onDropLink(): Promise<void> { if (await this.change(() => request(this.url('/invite'), 'DELETE'), 'The link could not be switched off.', 'The link no longer works.')) this.set('link', ''); }
  onCopied(): void { toast.success('Link copied.'); }

  // ---------------------------------------------------------------- the end

  onLeave(): void {
    this.ask('Leave this channel?', 'You no longer see it. Somebody has to add you again, or you join by an invite link.', 'Leave', () => this.end('/leave', 'POST', 'You left the channel.'));
  }
  onDelete(): void {
    this.ask('Delete this channel?', 'The channel, its messages and its files are deleted for every member. This cannot be undone.', 'Delete', () => this.end('', 'DELETE', 'Channel deleted.'));
  }
  private async end(path: string, method: string, text: string) {
    try { await request(this.url(path), method); this.listener?.gone(text); }
    catch (e) { this.set('error', e instanceof ApiError && e.status < 500 ? e.message : 'That did not work. Try again.'); }
  }

  private ask(title: string, text: string, label: string, action: () => Promise<void>) { this.action = action; this.model().setProperty('/channels/ask', {open: true, title, text, label}); }
  onAskClose(): void { this.action = undefined; this.model().setProperty('/channels/ask/open', false); }
  onAskOk(): void { const action = this.action; this.onAskClose(); void action?.(); }
}
