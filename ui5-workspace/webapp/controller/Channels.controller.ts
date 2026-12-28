import Controller from 'sap/ui/core/mvc/Controller';
import JSONModel from 'sap/ui/model/json/JSONModel';
import UIComponent from 'sap/ui/core/UIComponent';
import Event from 'sap/ui/base/Event';
import Control from 'sap/ui/core/Control';
import type View from 'sap/ui/core/mvc/View';
import { toast } from '@cinque/ui/dist/toast';
import { ApiError, postForm, request } from '../service/Api';
import ChannelStream from '../service/ChannelStream';
import Beat from '../model/Beat';
import {
  CATCH_UP_PAGES, checkName, headView, inviteToken, matching, PAGE, rowView, Thread, unreadTotal,
  type Channel, type ChannelMessage, type ChannelRow, type Mention
} from '../model/channels';
import type Component from '../Component';
import type ChannelPeople from './ChannelPeople.controller';

const API = '/chat/api/channels';
const LIST_EVERY = 20000;
/** What is shown for this long counts as read. */
const READ_AFTER = 600;

/**
 * Team channels: their rows in the list of conversations, and the channel that is open. Every member sees the
 * same thread and the same answers as they are written. The server checks the
 * membership on every call; this controller holds the part of the model under
 * /channels. The people and agents of a channel have a dialog of their own.
 *
 * @namespace agent.workspace.controller
 */
export default class Channels extends Controller {
  private me = '';
  private limits: any = {};
  private rows: ChannelRow[] = [];
  private channel?: Channel;
  private thread?: Thread;
  private stream?: ChannelStream;
  private beat?: Beat;
  private active = false;
  private version = 0;
  private listVersion = 0;
  private files: File[] = [];
  private busy = new Set<string>();
  private readTimer?: ReturnType<typeof setTimeout>;
  private readTo = 0;
  private painting = 0;
  /** What was typed and not sent, by channel. */
  private drafts = new Map<string, string>();
  private narrow = window.matchMedia('(max-width: 52rem)');
  private narrowChanged = () => this.set('narrow', this.narrow.matches);
  private shown = () => { if (!document.hidden && this.active) this.markRead(); };

  private model(): JSONModel { return this.getOwnerComponent()!.getModel() as JSONModel; }
  private get(path: string): any { return this.model().getProperty(`/channels/${path}`); }
  private set(path: string, value: any) { this.model().setProperty(`/channels/${path}`, value); }
  private row(event: Event): any { return (event.getSource() as Control).getBindingContext()!.getObject(); }
  private text(e: unknown, own: string): string { return e instanceof ApiError && e.status < 500 ? e.message : own; }
  private people(): ChannelPeople { return (this.byId('people') as View).getController() as ChannelPeople; }
  private go(id: string, replace = false) { (this.getOwnerComponent() as UIComponent).getRouter().navTo(id ? 'channel' : 'channels', id ? {id} : {}, replace); }
  private url(path = ''): string { return `${API}/${encodeURIComponent(this.channel!.id)}${path}`; }

  onInit(): void {
    this.narrow.addEventListener('change', this.narrowChanged); this.narrowChanged();
    document.addEventListener('visibilitychange', this.shown);
  }
  onExit(): void { this.close(); this.beat?.stop(); this.narrow.removeEventListener('change', this.narrowChanged); document.removeEventListener('visibilitychange', this.shown); }

  /** Called once, where the server offers channels. */
  start(me: string, limits: any): void {
    this.me = me; this.limits = limits || {};
    this.set('attach', [...(this.limits.media_types || []), '.txt', '.md', '.csv', '.json', '.docx', '.xlsx'].join(','));
    void this.loadList(); this.beat = new Beat(() => this.loadList(), LIST_EVERY);
  }

  // ---------------------------------------------------------------- the list

  private async loadList() {
    const version = ++this.listVersion;
    try {
      const rows = await request<ChannelRow[]>(API);
      if (version !== this.listVersion) return;
      this.rows = rows; this.set('listError', ''); this.set('loaded', true); this.showList();
      const row = rows.find(r => r.id === this.channel?.id);
      if (row && (row.members !== this.channel!.members.length || row.agents !== this.channel!.agents.length || row.name !== this.channel!.name)) void this.refreshChannel();
    } catch (e) {
      if (version !== this.listVersion) return;
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) this.beat?.stop();
      if (e instanceof ApiError && e.status === 401) this.set('expired', true);
      this.set('listError', this.text(e, 'The channels could not be read.'));
    }
  }
  /** The rows, as far as the search of the list leaves them. */
  showList(): void {
    const query = String(this.model().getProperty('/query') || '');
    this.set('rows', matching(this.rows, query).map(rowView)); this.set('count', this.rows.length); this.set('unread', unreadTotal(this.rows));
  }
  retry(): void { if (this.get('expired')) window.location.reload(); else void this.loadList(); }

  // ---------------------------------------------------------------- one channel

  async open(id: string): Promise<void> {
    if (!this.active) void this.loadList();
    this.active = true;
    if (id) this.set('notice', '');
    if (this.channel?.id === id) return;
    this.close();
    const version = ++this.version;
    this.set('selected', id); this.set('missing', false);
    if (!id) return;
    this.set('opening', true);
    try {
      const base = `${API}/${encodeURIComponent(id)}`;
      const [channel, messages, mentions] = await Promise.all([request<Channel>(base), request<ChannelMessage[]>(`${base}/messages`), request<Mention[]>(`${base}/mentions`)]);
      if (version !== this.version) return;
      this.channel = channel; this.thread = new Thread(messages, mentions); this.readTo = 0;
      this.set('prompt', this.drafts.get(id) || ''); this.set('open', true);
      this.showChannel(); this.paint();
      this.stream = new ChannelStream(id, {
        opened: again => { this.thread?.replay(); if (again) void this.catchUp(true); },
        event: event => { if (this.stranger(event)) void this.refreshChannel(); if (this.thread?.apply(event.type, event.data)) void this.catchUp(); this.paintSoon(); },
        refused: e => { if (e.status === 401) { this.set('expired', true); this.set('error', e.message); } else this.gone('You are no longer a member of this channel.'); }
      });
      this.toEnd();
    } catch (e) {
      if (version !== this.version) return;
      if (e instanceof ApiError && e.status === 404) this.set('missing', true);
      else { this.set('error', this.text(e, 'The channel could not be loaded.')); if (e instanceof ApiError && e.status === 401) this.set('expired', true); }
    } finally { if (version === this.version) this.set('opening', false); }
  }

  /** The page of an invite link: joins, and puts the channel in its place. */
  async join(token: string): Promise<void> {
    await this.open('');
    try { const c = await request<Channel>(`${API}/join`, 'POST', {token}); await this.loadList(); this.go(c.id, true); toast.success(`You are in “${c.name}”.`); }
    catch (e) {
      this.go('', true);
      const text = e instanceof ApiError && e.status === 404 ? 'This invite link does not work any more. Ask for a new one.' : this.text(e, 'You could not join the channel.');
      this.set('notice', text);
    }
  }

  leave(): void { this.active = false; this.close(); this.set('selected', ''); this.set('notice', ''); }
  private close() {
    if (this.channel) { const text = this.get('prompt'); if (text) this.drafts.set(this.channel.id, text); else this.drafts.delete(this.channel.id); }
    this.version++; this.stream?.stop(); this.stream = undefined; clearTimeout(this.readTimer); cancelAnimationFrame(this.painting); this.painting = 0;
    this.channel = undefined; this.thread = undefined; this.busy.clear(); this.files = []; this.showFiles(); this.people()?.close();
    this.set('open', false); this.set('messages', []); this.set('queue', []); this.set('confirms', []); this.set('error', ''); this.set('opening', false); this.set('sending', false); this.set('prompt', '');
  }
  private gone(text = '') { this.close(); this.go('', true); void this.loadList(); if (text) toast(text); }

  private toEnd() { setTimeout(() => (this.byId('thread') as any)?.scrollToEnd(), 60); }
  private showChannel() { this.set('head', headView(this.channel!)); }
  /** The stream does not say who came, left or was added. */
  private async refreshChannel(): Promise<void> {
    const version = this.version;
    try {
      const channel = await request<Channel>(this.url());
      if (version === this.version) { this.channel = channel; this.showChannel(); this.paint(); }
    } catch { /* The next beat of the list tries again. */ }
  }
  private stranger(event: {type: string; data: any}): boolean {
    return event.type === 'message' && event.data.author_kind === 'person' && !this.channel!.members.some(m => m.principal === event.data.author);
  }
  private paintSoon() { if (!this.painting) this.painting = requestAnimationFrame(() => { this.painting = 0; this.paint(); }); }
  private paint() {
    if (!this.thread || !this.channel) return;
    this.set('messages', this.thread.view(new Date(), this.channel.agents.map(a => a.name)));
    this.set('queue', this.thread.queue(this.me, this.channel, this.busy));
    const confirms = this.thread.confirmations(this.me, this.channel, this.busy);
    // The card takes its room from the thread: what it is about must not slide out of sight.
    if (confirms.length > this.get('confirms').length) this.toEnd();
    this.set('confirms', confirms);
    this.set('earlier', this.thread.earlier);
    this.markRead();
  }

  /** Reads what came since the last message, page by page. */
  private async catchUp(mentions = false) {
    const thread = this.thread, version = this.version;
    if (!thread) return;
    try {
      let full = true;
      for (let i = 0; i < CATCH_UP_PAGES && full; i++) {
        const page = await request<ChannelMessage[]>(this.url(`/messages?after=${thread.last()}`));
        if (version !== this.version) return;
        thread.addMessages(page); full = page.length >= PAGE;
      }
      if (full) { const page = await request<ChannelMessage[]>(this.url('/messages')); if (version !== this.version) return; thread.restart(page); }
      if (mentions) {
        const [list, channel] = await Promise.all([request<Mention[]>(this.url('/mentions')), request<Channel>(this.url())]);
        if (version !== this.version) return;
        thread.addMentions(list); this.channel = channel; this.showChannel();
      }
      // An answer that was stored as running when it was read has ended meanwhile.
      if (thread.messages.some(m => m.status === 'running' && !thread.mentions.some(x => x.id === m.mention_id && x.status === 'running'))) {
        const page = await request<ChannelMessage[]>(this.url('/messages')); if (version !== this.version) return; thread.addMessages(page);
      }
      this.paint();
    } catch { /* The next event or connection tries again. */ }
  }

  async onEarlier(): Promise<void> {
    const thread = this.thread, version = this.version;
    if (!thread || this.get('loadingEarlier')) return;
    this.set('loadingEarlier', true);
    try {
      const page = await request<ChannelMessage[]>(this.url(`/messages?before=${thread.first()}`));
      if (version === this.version) { thread.addEarlier(page); this.paint(); }
    } catch (e) { if (version === this.version) this.set('error', this.text(e, 'The earlier messages could not be loaded.')); }
    finally { this.set('loadingEarlier', false); }
  }

  private markRead() {
    clearTimeout(this.readTimer);
    this.readTimer = setTimeout(() => {
      const position = this.thread?.last() || 0;
      if (!this.channel || document.hidden || position <= this.readTo) return;
      this.readTo = position;
      const id = this.channel.id;
      void request(this.url('/read'), 'POST', {position}).then(() => {
        this.rows = this.rows.map(r => r.id === id ? {...r, unread: 0} : r); this.showList();
      }, () => { this.readTo = 0; });
    }, READ_AFTER);
  }

  // ---------------------------------------------------------------- writing

  onAttach(event: Event): void {
    for (const file of Array.from(event.getParameter('files' as never) as File[] || [])) {
      const total = this.files.reduce((sum, f) => sum + f.size, 0) + file.size;
      if (this.files.length >= (this.limits.max_files || 5)) { this.set('error', `Attach at most ${this.limits.max_files || 5} files.`); break; }
      if (file.size > (this.limits.max_file_bytes || Infinity) || total > (this.limits.max_total_bytes || Infinity)) { this.set('error', `${file.name} is too large.`); continue; }
      this.files.push(file);
    }
    this.showFiles();
  }
  private showFiles() { this.set('attachments', this.files.map((f, index) => ({index, name: f.name, label: `${f.name} · ${Math.ceil(f.size / 1024)} KB`}))); }
  onRemoveFile(event: Event): void { this.files.splice(this.row(event).index, 1); this.showFiles(); }

  async onSend(): Promise<void> {
    const text = String(this.get('prompt') || '').trim(), thread = this.thread, version = this.version;
    if (!text || !thread || this.get('sending')) return;
    this.set('sending', true); this.set('error', '');
    try {
      const {message, mentions} = await postForm(this.url('/messages'), text, this.files);
      if (version !== this.version) return;
      thread.forgetEnded(); thread.addMessages([message]);
      // The stream may be ahead of this answer: a mention it moved on is not taken back.
      thread.addMentions(mentions.filter((m: Mention) => !thread.mentions.some(x => x.id === m.id)));
      this.files = []; this.showFiles(); this.paint();
      this.toEnd();
    } catch (e) {
      if (version !== this.version) return;
      // The field empties itself after submit: what was not sent comes back.
      setTimeout(() => this.set('prompt', text), 0);
      this.set('error', this.text(e, 'The message could not be sent. Try again.'));
    } finally { if (version === this.version) this.set('sending', false); }
  }
  onToggleList(): void { const model = this.model(), open = !model.getProperty('/listOpen'); model.setProperty('/listOpen', open); (this.getOwnerComponent() as Component).rememberList(open); }
  onDismissError(): void { this.set('error', ''); }
  onReload(): void { window.location.reload(); }

  // ---------------------------------------------------------------- what an agent waits for

  onRun(event: Event): void { void this.decide(this.row(event).id, 'confirm', {run: true}); }
  onDecline(event: Event): void { void this.decide(this.row(event).id, 'confirm', {run: false}); }
  onStop(event: Event): void { void this.decide(this.row(event).id, 'cancel'); }
  private async decide(id: string, what: string, body?: unknown) {
    const thread = this.thread, version = this.version;
    if (!thread || this.busy.has(id)) return;
    this.busy.add(id); this.paint();
    try {
      const mention = await request<Mention>(this.url(`/mentions/${encodeURIComponent(id)}/${what}`), 'POST', body);
      if (version !== this.version) return;
      // The stream may have moved it on already: a later state is not taken back.
      const now = thread.mentions.find(m => m.id === id)?.status;
      if (what === 'cancel' || now === 'awaiting_confirm') thread.addMentions([mention]);
    } catch (e) {
      if (version !== this.version) return;
      this.set('error', this.text(e, 'That did not reach the server. Try again.'));
      void this.catchUp(true);
    } finally { if (version === this.version) { this.busy.delete(id); this.paint(); (this.byId('prompt') as Control).focus(); } }
  }
  onCopied(): void { toast.success('Answer copied.'); }

  // ---------------------------------------------------------------- a new channel, its people

  /** The dialog stands beside the list, which is there while no channel is. Answers whether it is done. */
  async create(): Promise<boolean> {
    const name = String(this.get('create/name') || '');
    // An invite link pasted here is an invitation, not a name.
    const token = inviteToken(name);
    if (token) { this.set('create/open', false); await this.join(token); return true; }
    const error = checkName(name);
    if (error) { this.set('create/error', error); return false; }
    this.set('create/busy', true);
    try {
      const c = await request<Channel>(API, 'POST', {name: name.trim()});
      this.set('create/open', false); await this.loadList(); this.go(c.id);
      // A channel of one person without an agent has nobody to answer: add them first.
      setTimeout(() => { if (this.channel?.id === c.id) void this.onPeople(); }, 400);
      return true;
    } catch (e) { this.set('create/error', this.text(e, 'The channel could not be created. Try again.')); return false; }
    finally { this.set('create/busy', false); }
  }

  onPeople(): Promise<void> { return this.showPeople('people'); }
  onAgents(): Promise<void> { return this.showPeople('agents'); }
  private async showPeople(part: 'people' | 'agents'): Promise<void> {
    const version = this.version;
    if (this.channel) await this.refreshChannel();
    if (!this.channel || version !== this.version) return;
    this.people().show(this.channel, this.me, {
      changed: c => { if (this.channel?.id !== c.id) return; this.channel = c; this.showChannel(); this.paint(); void this.loadList(); },
      gone: text => this.gone(text)
    }, part);
  }
}
