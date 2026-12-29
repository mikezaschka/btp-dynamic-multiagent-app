import Controller from 'sap/ui/core/mvc/Controller';
import JSONModel from 'sap/ui/model/json/JSONModel';
import UIComponent from 'sap/ui/core/UIComponent';
import Event from 'sap/ui/base/Event';
import Control from 'sap/ui/core/Control';
import { toast } from '@cinque/ui/dist/toast';
import {ApiError, request, sendTurn, reattach, type StreamEvent} from '../service/Api';
import {
  contextView, fileView, greeting, groupConversations, modelLabel, steps, timeLabel, usageRows, workedLabel, type Step
} from '../model/present';
import Confirmations from './Confirmations';
import type { CardDecision } from '../model/confirm';
import { BLOCKED, signInView, TIMEOUT, WAITING, wantsSignIn, type Connector, type Note } from '../model/connectors';
import { listConnectors, signIn } from '../service/SignIn';
import { lineView } from '../model/memory';
import type Channels from './Channels.controller';
import type Connectors from './Connectors.controller';
import type Memory from './Memory.controller';
import type Routines from './Routines.controller';
import type Dashboards from './Dashboards.controller';
import type DashboardForm from './DashboardForm.controller';
import type Drawn from './Drawn.controller';
import { askedFor, isDashboard, type Dashboard } from '../model/dashboards';
import type Skills from './Skills.controller';
import { rows } from '../model/skills';
import type Inbox from './Inbox.controller';
import type View from 'sap/ui/core/mvc/View';
import type Component from '../Component';
import type { Look, Mode } from '../theme/looks';

const DISCARD = ['Discard changes?', 'Your saved agent will remain unchanged.'] as const;
const PHONE = 640;
const SIDE_KEY = 'workspace-side';
type Side = 'details' | 'files' | 'dashboard';
/** A dashboard takes the room the files take. */
const shareOf = (kind: Side) => kind === 'details' ? 'details' : 'files';

/**
 * The one controller of the workspace. It keeps the existing same-origin APIs
 * and their authorisation; the views are those of the Jule example.
 *
 * @namespace agent.workspace.controller
 */
export default class App extends Controller {
  private catalog: any = {agents: [], skills: []};
  private mine: any[] = [];
  private shared: any[] = [];
  private personalSkills: any[] = [];
  private ready: Promise<void>;
  private stream?: AbortController;
  private streamId = '';
  private streamEvents: StreamEvent[] = [];
  private streamText = '';
  private files: File[] = [];
  private searchTimer?: ReturnType<typeof setTimeout>;
  private searchVersion = 0;
  private reconnect?: AbortController;
  private reconnectId = '';
  private sideOpener?: Control;
  private routeVersion = 0;
  private original: any;
  private poll?: ReturnType<typeof setTimeout>;
  private pending?: () => void;
  private lastHash = '';
  /** What a new conversation starts with, where another page led to it. */
  private firstPrompt = '';
  private ignoreRoute = false;
  /** When a menu inside a row or a card was last clicked: that click reaches the row as well and is not meant for it. */
  private menuClicked = 0;
  /** The channel that was open last, where it was the last of the conversations. */
  private lastChannel = '';
  private listening: HTMLElement | null = null;
  private narrow = window.matchMedia('(max-width: 52rem)');
  private sideShares: Record<'details' | 'files', number> = {details: 30, files: 46};
  private narrowChanged = () => this.layoutSide();
  /** The steps the reader unfolded, by message and step. */
  private openSteps = new Set<string>();
  /** What is known of the connectors an answer asks a sign-in for; `here`: signed in from the conversation. */
  private signIns = new Map<string, {status?: string; here?: boolean; note?: Note}>();
  private confirmations = new Confirmations(() => this.set('/messages', (this.get('/messages') || []).map((m: any) => m.cards?.length ? this.present(m) : m)));

  private previewMessage = (event: MessageEvent) => {
    const frame = this.byId('previewFrame')?.getDomRef() as HTMLIFrameElement;
    if (event.origin === location.origin && event.source === frame?.contentWindow && event.data?.type === 'workspace-preview-close') this.onCloseSide();
  };
  private visibility = () => { if (!document.hidden && this.get('/chat/id') && !this.stream) void this.refreshConversation(); };
  private unload = (event: BeforeUnloadEvent) => { if (this.get('/dirty')) { event.preventDefault(); event.returnValue = ''; } };
  private viewport = () => document.documentElement.style.setProperty('--viewport-height', `${window.visualViewport?.height || window.innerHeight}px`);

  private model(): JSONModel { return this.getOwnerComponent()!.getModel() as JSONModel; }
  private component(): Component { return this.getOwnerComponent() as Component; }
  private router() { return (this.getOwnerComponent() as UIComponent).getRouter(); }
  private get(path: string): any { return this.model().getProperty(path); }
  private set(path: string, value: any) { this.model().setProperty(path, value); }
  private row(event: Event): any { return (event.getSource() as Control).getBindingContext()?.getObject(); }
  private inbox(): Inbox { return (this.byId('inbox') as View).getController() as Inbox; }
  private memory(): Memory { return (this.byId('memory') as View).getController() as Memory; }
  private channels(): Channels { return (this.byId('channels') as View).getController() as Channels; }
  private skills(): Skills { return (this.byId('skillForm') as View).getController() as Skills; }
  private dashboards(): Dashboards { return (this.byId('dashboards') as View).getController() as Dashboards; }
  private dashboardForm(): DashboardForm { return (this.byId('dashboardForm') as View).getController() as DashboardForm; }
  private drawn(): Drawn { return (this.byId('drawn') as View).getController() as Drawn; }
  private routines(): Routines { return (this.byId('routines') as View).getController() as Routines; }
  private connectors(): Connectors { return (this.byId('connectors') as View).getController() as Connectors; }
  private phone(): boolean { return window.innerWidth <= PHONE; }

  onInit(): void {
    window.addEventListener('message', this.previewMessage);
    try {
      const kept = JSON.parse(localStorage.getItem(SIDE_KEY) || '{}');
      for (const kind of ['details', 'files'] as const) if (kept[kind] >= 20 && kept[kind] <= 65) this.sideShares[kind] = kept[kind];
    } catch { /* The defaults hold. */ }
    this.narrow.addEventListener('change', this.narrowChanged);
    this.set('/greeting/heading', greeting(new Date()));
    this.ready = this.bootstrap();
    this.router().attachRouteMatched(this.onRoute, this);
    this.router().attachBypassed(() => this.router().navTo('home', {}, true));
    this.router().initialize();
    window.addEventListener('beforeunload', this.unload);
    document.addEventListener('visibilitychange', this.visibility);
    window.visualViewport?.addEventListener('resize', this.viewport);
    this.viewport();
  }

  onExit(): void {
    this.confirmations.stop();
    this.stream?.abort(); this.reconnect?.abort(); clearTimeout(this.poll); clearTimeout(this.searchTimer);
    window.removeEventListener('message', this.previewMessage); this.narrow.removeEventListener('change', this.narrowChanged);
    window.removeEventListener('beforeunload', this.unload);
    document.removeEventListener('visibilitychange', this.visibility);
    window.visualViewport?.removeEventListener('resize', this.viewport);
  }

  onAfterRendering(): void {
    const picker = this.byId('attachmentPicker')?.getDomRef() as HTMLInputElement;
    if (picker) picker.onchange = () => { this.addFiles(Array.from(picker.files || [])); picker.value = ''; };
    const prompt = this.byId('prompt')?.getDomRef() as HTMLElement;
    if (prompt) prompt.onpaste = (event: ClipboardEvent) => {
      const files = Array.from(event.clipboardData?.files || []);
      if (files.length) { event.preventDefault(); this.addFiles(files); }
    };
    const shell = this.byId('shell')?.getDomRef() as HTMLElement | null;
    if (!shell || shell === this.listening) return;
    this.listening = shell;
    shell.ondragover = event => { if (event.dataTransfer?.types.includes('Files')) event.preventDefault(); };
    shell.ondrop = event => {
      if (event.dataTransfer?.files.length && this.get('/nav') === 'chat') { event.preventDefault(); this.addFiles(Array.from(event.dataTransfer.files)); }
    };
    shell.addEventListener('click', event => {
      if ((event.target as HTMLElement).closest('.wsList cq-menu, .wsTiles cq-menu, .wsFiles cq-link')) this.menuClicked = Date.now();
    }, true);
  }

  private report(error: any) {
    this.set('/error', error?.message || String(error));
    if (error instanceof ApiError && error.status === 401) this.set('/sessionExpired', true);
    if (error instanceof ApiError && error.status === 403) { this.set('/admin', false); this.set('/editable', false); }
  }

  // ---------------------------------------------------------------- start

  private async bootstrap() {
    try {
      const me = await request('/chat/api/me');
      this.set('/principal', me.principal); this.set('/developer', me.developer); this.set('/limits', me.limits); this.set('/connectorsOn', !!me.connectors); this.set('/memoryOn', !!me.memory);
      if (me.channels) { this.set('/channelsOn', true); this.channels().start(me.principal, me.limits); }
      this.drawn().start({close: () => this.onCloseSide(), save: (file, title) => this.saveDashboard(file, title)});
      if (me.dashboards) {
        this.set('/dashboardsOn', true);
        this.dashboards().start({edit: (d, saved) => this.dashboardForm().edit(d, saved), list: () => this.navigate('dashboards'), connectors: () => this.navigate('connectors'), start: () => { this.firstPrompt = 'Make a dashboard that shows '; this.navigate('home'); }});
      }
      if (me.routines) { this.set('/routinesOn', true); this.routines().start(me.max_routines); }
      if (me.approver) { this.set('/approver', true); this.inbox().start(); }
      const models = [{name: '', label: 'Default model'}, ...me.models.map((m: any) => typeof m === 'string' ? {name: m, label: m} : {...m, name: m.name || m.id, label: m.label || m.name || m.id})];
      this.set('/models', models); this.set('/modelMenu', models);
      try { await request('/admin/api/whoami'); this.set('/admin', true); }
      catch (e) { if (!(e instanceof ApiError && e.status === 403)) throw e; }
      await this.loadCatalog(); await this.loadConversations();
    } catch (e) { this.report(e); }
    finally { this.set('/loading', false); }
  }

  private async loadCatalog() {
    const access = this.get('/chat/access') || 'basic';
    const [catalog, mine, skills] = await Promise.all([
      request(`/chat/api/catalog?access=${access}`), request('/chat/api/my/agents'), request('/chat/api/my/skills')]);
    this.catalog = catalog; this.mine = mine; this.personalSkills = skills;
    this.set('/agentMenu', {
      mine: mine.filter((a: any) => access === 'advanced' || a.tier !== 'advanced').map((a: any) => ({ref: a.ref, name: a.name})),
      shared: catalog.agents.map((a: any) => ({ref: a.ref, name: a.name}))
    });
    this.set('/counts', {mine: mine.length, shared: this.get('/admin') && this.shared.length ? this.shared.length : catalog.agents.length, skills: catalog.skills.length + skills.length});
    this.set('/chat/agent_name', this.agentName(this.get('/chat/agent_ref')));
  }

  private agentOptions(): any[] { const menu = this.get('/agentMenu'); return [...menu.mine, ...menu.shared]; }
  private agentName(ref: string): string { return ref ? this.agentOptions().find(a => a.ref === ref)?.name || this.get('/chat/agent_name') || 'Agent' : 'Orchestrator'; }

  private async loadConversations(more = false) {
    const version = ++this.searchVersion;
    const query = this.get('/query') || '';
    const existing = this.get('/conversations') || [];
    const before = more && existing.length ? existing.at(-1).updated_at : '';
    this.set('/searchLoading', true);
    try {
      const conversations = await request(`/chat/api/conversations?limit=50&q=${encodeURIComponent(query)}${before ? '&before=' + encodeURIComponent(before) : ''}`);
      if (version !== this.searchVersion) return;
      this.set('/conversations', more ? [...existing, ...conversations.filter((c: any) => !existing.some((e: any) => e.id === c.id))] : conversations);
      this.set('/canLoadMore', conversations.length === 50); this.regroup();
    } finally { if (version === this.searchVersion) this.set('/searchLoading', false); }
  }

  private regroup() { this.set('/groups', groupConversations(this.get('/conversations') || [], this.get('/groupOpen'), new Date())); }
  async onLoadMore(): Promise<void> { try { await this.loadConversations(true); } catch (e) { this.report(e); } }
  onGroup(event: Event): void { const key = this.row(event).key; this.set(`/groupOpen/${key}`, !this.get(`/groupOpen/${key}`)); this.regroup(); }
  onSearch(): void {
    this.channels().showList();
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => void this.loadConversations().catch(e => this.report(e)), 250);
  }

  // ---------------------------------------------------------------- routes

  private onRoute(event: Event): void {
    if (this.ignoreRoute) { this.ignoreRoute = false; return; }
    const name = event.getParameter('name' as never) as string;
    const args = event.getParameter('arguments' as never) as any;
    const hash = window.location.hash;
    if (this.get('/dirty')) {
      // Browser Back/Forward is subject to the same unsaved-changes guard.
      this.ignoreRoute = true; this.router().getHashChanger().replaceHash(this.lastHash.replace(/^#/, ''), 'Unknown');
      this.ask(DISCARD[0], DISCARD[1], () => { this.set('/dirty', false); this.router().getHashChanger().setHash(hash.replace(/^#/, '')); }, 'Discard');
    } else { this.lastHash = hash; void this.openRoute(name, args); }
  }

  private async openRoute(name: string, args: any) {
    const version = ++this.routeVersion;
    await this.ready; if (version !== this.routeVersion) return;
    this.reconnect?.abort(); this.reconnect = undefined; this.reconnectId = ''; clearTimeout(this.poll);
    this.closeSide(false); this.files = []; this.updateFiles();
    this.set('/error', '');
    if (this.get('/nav') === 'inbox' && !name.startsWith('inbox')) this.inbox().leave();
    if (this.get('/nav') === 'memory' && !name.startsWith('memory')) this.memory().leave();
    if (this.get('/nav') === 'channels' && !['channels', 'channel', 'join'].includes(name)) this.channels().leave();
    if (this.get('/nav') === 'agents') this.skills().leave();
    if (this.get('/nav') === 'dashboards' && !name.startsWith('dashboard')) this.dashboards().leave();
    this.dashboardForm().leave();
    if (this.get('/nav') === 'routines' && name !== 'routines') this.routines().leave();
    if (this.get('/nav') === 'connectors' && name !== 'connectors') this.connectors().leave();
    try {
      if (name === 'memory' || name === 'memoryNote') {
        this.set('/nav', 'memory'); this.set('/editor', null);
        if (this.get('/memoryOn')) await this.memory().open(args.note || '');
      } else if (name === 'channels' || name === 'channel' || name === 'join') {
        this.set('/nav', 'channels'); this.set('/editor', null); this.lastChannel = args.id || '';
        if (this.get('/channelsOn')) { if (name === 'join') await this.channels().join(args.token); else await this.channels().open(args.id || ''); }
        // Without a channel there is nothing to read in a narrow window but the list, or why there is none.
        if (this.narrow.matches && version === this.routeVersion && this.get('/nav') === 'channels') this.set('/listOpen', name === 'channels' && !this.get('/channels/notice'));
      } else if (name === 'dashboards' || name === 'dashboard') {
        this.set('/nav', 'dashboards'); this.set('/editor', null);
        if (this.get('/dashboardsOn')) await this.dashboards().open(args.id || '');
      } else if (name === 'routines') {
        this.set('/nav', 'routines'); this.set('/editor', null);
        if (this.get('/routinesOn')) await this.routines().open();
      } else if (name === 'connectors') {
        this.set('/nav', 'connectors'); this.set('/editor', null);
        if (this.get('/connectorsOn')) await this.connectors().open();
      } else if (name === 'inbox' || name === 'inboxItem') {
        this.set('/nav', 'inbox'); this.set('/editor', null);
        if (this.get('/approver')) await this.inbox().open(args.id || '');
      } else if (name === 'home' || name === 'chat') {
        this.set('/nav', 'chat'); this.set('/editor', null); this.lastChannel = '';
        if (name === 'home') { this.resetChat(); if (this.firstPrompt) { this.set('/prompt', this.firstPrompt); this.firstPrompt = ''; this.focusPrompt(); } } else await this.openConversation(args.id, version);
      } else {
        const scope = ['mine', 'shared', 'skills'].includes(args.scope) ? args.scope : 'mine';
        this.set('/nav', 'agents'); this.set('/scope', scope);
        if (name !== 'agent') this.set('/editor', null);
        await this.loadAgents();
        if (version !== this.routeVersion) return;
        if (name === 'agent' && scope !== 'skills') await this.openAgent(args.id, version);
      }
    } catch (e) { if (version === this.routeVersion) this.report(e); }
  }

  private navigate(name: string, args = {}) {
    const go = () => { this.set('/dirty', false); this.router().navTo(name, args); };
    if (this.get('/dirty')) this.ask(DISCARD[0], DISCARD[1], go, 'Discard'); else go();
  }

  /** Writes the address of what is already shown. A route event follows only if the address changes. */
  private rewrite(name: string, args = {}) {
    const next = this.router().getURL(name, args) || '', now = window.location.hash.replace(/^#\/?/, '');
    if (next.replace(/^\//, '') !== now) { this.ignoreRoute = true; this.router().navTo(name, args, true); }
    this.lastHash = window.location.hash;
  }

  /** Back to what was open last, a channel or a conversation. */
  onChat(): void {
    if (this.lastChannel) this.navigate('channel', {id: this.lastChannel});
    else this.navigate(this.get('/chat/id') ? 'chat' : 'home', this.get('/chat/id') ? {id: this.get('/chat/id')} : {});
  }
  onAgents(): void { this.navigate('agents', {scope: this.get('/scope') || 'mine'}); }
  onMemory(): void { this.navigate('memory'); }
  onOpenChannel(event: Event): void {
    if (this.narrow.matches) this.set('/listOpen', false);
    this.navigate('channel', {id: this.row(event).id});
  }
  onChannelGroup(): void { this.set('/groupOpen/channels', this.get('/groupOpen/channels') === false); }
  onRetryChannels(): void { this.channels().retry(); }
  onNewChannel(): void { this.set('/channels/create', {open: true, name: '', error: '', busy: false}); }
  onNewChannelInput(): void { this.set('/channels/create/error', ''); }
  onNewChannelClose(): void { this.set('/channels/create/open', false); }
  async onCreateChannel(): Promise<void> { if (!await this.channels().create()) (this.byId('channelName') as Control).focus(); }
  onDashboards(): void { this.navigate('dashboards'); }
  onRoutines(): void { this.navigate('routines'); }
  onConnectors(): void { this.navigate('connectors'); }
  onInbox(): void { this.navigate('inbox'); }
  onScope(): void { this.navigate('agents', {scope: this.get('/scope')}); }
  onBackToAgents(): void { this.navigate('agents', {scope: this.get('/scope')}); }
  onNewChat(): void {
    if (this.phone()) this.setList(false);
    if (!this.get('/chat/id') && this.get('/nav') === 'chat') { this.resetChat(); this.focusPrompt(); } else this.navigate('home');
  }
  private setList(open: boolean) { this.set('/listOpen', open); this.component().rememberList(open); }
  onToggleList(): void { this.setList(!this.get('/listOpen')); }
  private focusPrompt() { setTimeout(() => (this.byId('prompt') as Control | undefined)?.focus(), 0); }

  onOpenConversation(event: Event): void {
    if (Date.now() - this.menuClicked < 100) return;
    if (this.narrow.matches) this.set('/listOpen', false);
    this.navigate('chat', {id: this.row(event).id});
  }

  onChatRowMenu(event: Event): void {
    const chosen = (event.getSource() as any).getValue(), row = this.row(event);
    if (chosen === 'rename') this.set('/rename', {open: true, title: row.title, id: row.id});
    else if (chosen === 'delete') this.deleteConversation(row.id);
  }

  onChatMenu(event: Event): void {
    const chosen = (event.getSource() as any).getValue();
    this.sideOpener = this.byId('chatMore') as Control;
    if (chosen === 'new') this.onNewChat();
    else if (chosen === 'rename') this.set('/rename', {open: true, title: this.get('/chat/title'), id: this.get('/chat/id')});
    else if (chosen === 'context') void this.openContext();
    else if (chosen === 'files') this.openPreview();
    else if (chosen === 'delete') this.deleteConversation(this.get('/chat/id'));
  }

  onUserMenu(event: Event): void {
    const chosen = String((event.getSource() as any).getValue());
    if (chosen === 'admin') window.open('/admin', '_blank', 'noopener');
    else if (chosen === 'classic') window.location.assign('/chat');
  }

  onLook(event: Event): void { this.component().setLook((event.getSource() as any).getValue() as Look); }
  onMode(event: Event): void { this.component().setMode((event.getSource() as any).getValue() as Mode); }

  // ---------------------------------------------------------------- conversation

  private setChat(chat: any) {
    const model = chat.model || '';
    this.set('/chat', {...chat, agent_ref: chat.agent_ref || '', model, modelLabel: modelLabel(this.get('/models'), model),
      access: chat.access || 'basic', advanced: chat.access === 'advanced', agent_name: chat.agent_name || this.agentName(chat.agent_ref || '')});
  }

  private resetChat() {
    this.files = []; this.updateFiles(); this.reconnect?.abort(); this.reconnectId = '';
    this.setChat({id: '', title: '', agent_ref: '', model: '', access: 'basic', status: 'idle'});
    this.set('/context', contextView(null)); this.set('/detail', {index: -1, steps: [], worked: '', usage: []});
    this.set('/greeting/heading', greeting(new Date()));
    this.set('/messages', []); this.set('/working', ''); this.set('/prompt', ''); this.set('/runningElsewhere', false);
    this.set('/sending', false); this.set('/promptStatus', 'ready');
    void this.loadCatalog().catch(e => this.report(e));
  }

  private async openConversation(id: string, version = this.routeVersion) {
    if (this.get('/chat/id') !== id) { this.set('/context', contextView(null)); this.set('/detail', {index: -1, steps: [], worked: '', usage: []}); }
    const chat = await request(`/chat/api/conversations/${encodeURIComponent(id)}`);
    if (version !== this.routeVersion) return;
    this.setChat(chat);
    this.set('/messages', this.presentAll(chat.messages));
    if (this.streamId === id) for (const event of this.streamEvents) this.onStream(event, this.streamText);
    const running = chat.status === 'running';
    this.set('/sending', running); this.set('/promptStatus', running ? 'streaming' : 'ready');
    this.set('/runningElsewhere', running && this.streamId !== id);
    this.set('/working', running ? 'Working…' : '');
    await this.loadCatalog();
    this.refreshDetail();
    if (running && this.streamId !== id && this.reconnectId !== id) void this.attachStream(id);
    if (this.get('/messages').some((m: any) => m.signIns.length)) void listConnectors().then(list => this.knowConnectors(list.connectors)).catch(() => { /* The notices stay as they were stored. */ });
    void this.refreshContext(id).catch(() => { /* Context remains available on demand. */ });
  }

  private presentAll(messages: any[]): any[] {
    const out: any[] = [];
    for (const m of messages) this.append(out, m);
    return out;
  }

  /** Adds a message to the list; a question that starts anew has its time over it. */
  private append(list: any[], m: any) {
    const created = m.created_at || new Date().toISOString();
    const time = m.role === 'user' ? timeLabel(created, list.at(-1)?.created_at, new Date()) : '';
    list.push(this.present({...m, created_at: created, time}));
  }

  /** What the views show of one message. Idempotent: it reads only what the API or the stream gave. */
  private present(m: any) {
    const parts = m.parts || [];
    const usage = parts.find((p: any) => p.type === 'usage');
    const all: Step[] = steps(parts);
    const files = [...(m.files || [])];
    for (const p of parts.filter((p: any) => p.type === 'file')) if (!files.some((f: any) => (f.id || f.file_id) === p.file_id)) files.push({...p, id: p.file_id});
    const authText = [m.content || '', ...parts.map((p: any) => p.text || p.output || '')].join('\n');
    let authUrl = '';
    for (const match of authText.matchAll(/\]\(([^\s)]+)\)/g)) {
      try { const url = new URL(match[1], location.origin); if (url.origin === location.origin && url.pathname === '/oauth/login') { authUrl = url.href; break; } } catch { /* Not a URL. */ }
    }
    const working = m.role === 'assistant' && m.status === 'running';
    return {...m, content: m.content || '', error: m.error || '', working,
      time: m.time || '',
      speaker: m.role === 'assistant' ? this.get('/chat/agent_name') || 'Orchestrator' : '',
      steps: all, live: all.slice(-5),
      worked: working ? '' : workedLabel(m.status, usage, all.length),
      usage: usageRows(usage),
      hasArtifacts: files.length > 0 || (this.get('/chat/access') === 'advanced' && /```[\s\S]*```/.test(m.content || '')),
      notes: parts.filter((p: any) => ['note', 'message'].includes(p.type) && p.text),
      memories: parts.map(lineView).filter(Boolean),
      signIns: parts.map((p: any) => signInView(p, this.signIns.get(String(p.connector_id)))).filter(Boolean),
      cards: this.confirmations.views(parts, this.get('/chat/id')),
      files: files.map(fileView), authUrl};
  }

  private async attachStream(id: string) {
    const controller = new AbortController(); this.reconnect = controller; this.reconnectId = id;
    try {
      await reattach(id, event => { if (this.get('/chat/id') === id && !controller.signal.aborted) this.onStream(event, ''); }, controller.signal);
    } catch (e: any) { if (e.name !== 'AbortError' && !(e instanceof ApiError && e.status === 409)) this.report(e); }
    finally {
      if (this.reconnect === controller) {
        this.reconnect = undefined; this.reconnectId = '';
        if (this.get('/chat/id') === id) this.scheduleRefresh();
      }
    }
  }

  private scheduleRefresh() { clearTimeout(this.poll); this.poll = setTimeout(() => void this.refreshConversation(), 1800); }
  private async refreshConversation() {
    const id = this.get('/chat/id'); if (!id || this.streamId === id) return;
    try { await this.openConversation(id); } catch (e) { this.report(e); }
  }

  // ---------------------------------------------------------------- who answers

  onAgentPick(event: Event): void {
    const chosen = String((event.getSource() as any).getValue());
    if (!chosen.startsWith('ref:')) return;
    this.set('/chat/agent_ref', chosen.slice(4)); this.set('/chat/agent_name', this.agentName(chosen.slice(4)));
    void this.applySettings();
  }
  onAgentRemove(): void { this.set('/chat/agent_ref', ''); this.set('/chat/agent_name', 'Orchestrator'); void this.applySettings(); }
  onModelPick(event: Event): void {
    const chosen = String((event.getSource() as any).getValue());
    if (!chosen.startsWith('model:')) return;
    this.set('/chat/model', chosen.slice(6)); this.set('/chat/modelLabel', modelLabel(this.get('/models'), chosen.slice(6)));
    void this.applySettings();
  }
  onAdd(event: Event): void {
    const chosen = (event.getSource() as any).getValue();
    if (chosen === 'file') (this.byId('attachmentPicker')?.getDomRef() as HTMLInputElement)?.click();
    else if (chosen === 'context') { this.sideOpener = this.byId('addButton') as Control; void this.openContext(); }
    else if (chosen === 'advanced') void this.applyAccess(this.get('/chat/advanced') ? 'advanced' : 'basic');
  }
  onAdvancedRemove(): void { this.set('/chat/advanced', false); void this.applyAccess('basic'); }

  /** The agent and the model of the next turn: the existing PATCH, with the server's rules. */
  private async applySettings() {
    try {
      const {id, agent_ref, model, access} = this.get('/chat');
      if (id) await request(`/chat/api/conversations/${id}`, 'PATCH', {agent_ref: agent_ref || null, model: model || null, access});
      await this.loadCatalog();
      if (agent_ref && !this.agentOptions().some(a => a.ref === agent_ref)) { this.set('/chat/agent_ref', ''); this.set('/chat/agent_name', 'Orchestrator'); }
      if (id) await this.refreshContext(id);
    } catch (e) { this.report(e); if (this.get('/chat/id')) await this.refreshConversation(); }
  }

  private async applyAccess(access: string) {
    try {
      const id = this.get('/chat/id');
      if (id) this.setChat(await request(`/chat/api/conversations/${id}`, 'PATCH', {access}));
      else { this.set('/chat/access', access); this.set('/chat/advanced', access === 'advanced'); }
      await this.loadCatalog();
      if (this.get('/chat/agent_ref') && !this.agentOptions().some(a => a.ref === this.get('/chat/agent_ref'))) { this.set('/chat/agent_ref', ''); this.set('/chat/agent_name', 'Orchestrator'); }
      if (id) await this.refreshContext(id);
    } catch (e) { this.report(e); await this.refreshConversation(); }
  }

  // ---------------------------------------------------------------- a turn

  async onSend(): Promise<void> {
    const text = (this.get('/prompt') || '').trim();
    if (!text || this.get('/sending')) return;
    if (this.stream) { this.report(new Error('Another conversation is still responding. Open it to stop it, or wait for it to finish.')); return; }
    this.set('/error', ''); this.set('/sending', true); this.set('/promptStatus', 'submitted');
    let id = this.get('/chat/id'), started = false;
    try {
      if (!id) {
        const {agent_ref, model, access} = this.get('/chat');
        const chat = await request('/chat/api/conversations', 'POST', {agent_ref: agent_ref || null, model: model || null, access});
        id = chat.id; this.setChat(chat);
        this.rewrite('chat', {id});
      }
      const files = [...this.files];
      if (files.length > this.get('/limits/max_files')) throw new Error(`Choose at most ${this.get('/limits/max_files')} files.`);
      this.stream = new AbortController(); this.streamId = id; this.streamEvents = []; this.streamText = text;
      let done = false;
      await sendTurn(id, text, files, event => {
        this.streamEvents.push(event);
        if (event.type === 'start') {
          started = true;
          if (this.get('/chat/id') === id) { this.set('/prompt', ''); this.files = []; this.updateFiles(); }
        }
        if (event.type === 'done') done = true;
        if (this.get('/chat/id') === id) this.onStream(event, text);
      }, this.stream.signal);
      if (!done) throw new Error('The connection was interrupted. The response may still be running; refreshing its saved state.');
    } catch (e: any) {
      // The field empties itself after submit: a turn that never started gets its text back.
      if (!started) setTimeout(() => this.set('/prompt', text), 0);
      if (e.name !== 'AbortError') this.report(e);
    } finally {
      this.stream = undefined; this.streamId = ''; this.streamEvents = []; this.streamText = '';
      if (this.get('/chat/id') === id) {
        this.set('/sending', false); this.set('/promptStatus', 'ready');
        await this.refreshConversation();
      }
      await this.loadConversations().catch(e => this.report(e));
    }
  }

  private onStream(event: StreamEvent, text: string) {
    const d = event.data, messages = [...this.get('/messages')];
    if (event.type === 'start') {
      this.set('/runningElsewhere', false);
      // Reattach replays the full turn: reset its assistant exactly once.
      if (!messages.some((m: any) => m.id === d.user_message_id)) this.append(messages, {id: d.user_message_id, role: 'user', content: text, files: d.files});
      const index = messages.findIndex((m: any) => m.id === d.assistant_message_id);
      const answer = this.present({id: d.assistant_message_id, role: 'assistant', status: 'running', parts: [], created_at: new Date().toISOString()});
      if (index >= 0) messages[index] = answer; else messages.push(answer);
      this.set('/sending', true); this.set('/promptStatus', 'streaming'); this.set('/working', 'Working…');
    }
    const answer = messages.at(-1);
    if (answer?.role === 'assistant') {
      const parts = answer.parts ||= [];
      if (event.type === 'text') answer.content += d.delta || '';
      if (['tool', 'agent', 'usage'].includes(event.type)) {
        const previous = parts.find((p: any) => p.type === event.type && (event.type === 'usage' || p.id === d.id));
        if (previous) Object.assign(previous, d); else parts.push({type: event.type, ...d});
      }
      if (event.type === 'note') this.set('/working', d.text || 'Working…');
      if (event.type === 'memory') parts.push({type: 'memory', ...d});
      if (event.type === 'message') parts.push({type: event.type, ...d});
      if (event.type === 'file' && !parts.some((p: any) => p.type === 'file' && p.file_id === d.file_id)) parts.push({type: 'file', ...d});
      if (event.type === 'connector') {
        // The server just said so: what was known before is out of date.
        this.signIns.delete(String(d.connector_id));
        const previous = parts.find((p: any) => p.type === 'connector' && p.connector_id === d.connector_id);
        if (previous) Object.assign(previous, d); else parts.push({type: 'connector', ...d});
      }
      if (event.type === 'confirm') {
        const previous = parts.find((p: any) => p.type === 'confirm' && p.id === d.id);
        if (previous) previous.card = d; else parts.push({type: 'confirm', id: d.id, card: d});
      }
      if (event.type === 'error') { answer.error = d.message; answer.status = 'error'; this.set('/working', ''); }
      if (event.type === 'done') { this.set('/working', ''); answer.status = d.status; this.set('/sending', false); this.set('/promptStatus', 'ready'); }
      messages[messages.length - 1] = this.present(answer);
    }
    if (event.type === 'title') this.set('/chat/title', d.title);
    this.set('/messages', messages);
    if (this.get('/detail/index') === messages.length - 1) this.refreshDetail();
  }

  async onStop(): Promise<void> {
    try { const id = this.get('/chat/id'); if (id) { this.set('/working', 'Stopping…'); await request(`/chat/api/conversations/${id}/cancel`, 'POST'); } }
    catch (e) { this.report(e); }
  }

  // ---------------------------------------------------------------- attachments

  private addFiles(incoming: File[]) {
    if (this.get('/sending')) return;
    const limits = this.get('/limits') || {};
    for (const file of incoming) {
      if (this.files.length >= (limits.max_files || 5) || file.size > limits.max_file_bytes || this.files.reduce((sum, f) => sum + f.size, 0) + file.size > limits.max_total_bytes) {
        this.report(new Error(`Cannot attach ${file.name}: attachment count or size limit exceeded.`)); continue;
      }
      this.files.push(file);
    }
    this.updateFiles();
  }
  private updateFiles() { this.set('/attachments', this.files.map((f, index) => ({index, name: f.name, label: `${f.name} · ${Math.ceil(f.size / 1024)} KB`}))); }
  onRemoveFile(event: Event): void { this.files.splice(this.row(event).index, 1); this.updateFiles(); }

  onConnectorSignin(event: Event): void {
    const href = this.row(event).authUrl; if (!href) return;
    const url = new URL(href, location.origin);
    if (url.origin === location.origin && url.pathname === '/oauth/login') { const popup = window.open(url.href, 'mcp_auth', 'width=520,height=720'); if (!popup) window.location.assign(url.href); }
  }
  private knowConnectors(connectors: Connector[]) {
    for (const c of connectors) this.signIns.set(c.id, {...this.signIns.get(c.id), status: c.status});
    this.set('/messages', this.get('/messages').map((m: any) => (m.parts || []).some((p: any) => p.type === 'connector') ? this.present(m) : m));
  }
  onPartSignIn(event: Event): void {
    const {id} = this.row(event), say = (note?: Note) => { this.signIns.set(id, {...this.signIns.get(id), note}); this.knowConnectors([]); };
    const opened = signIn(id, (how, list) => {
      const now = list?.connectors.find(c => c.id === id);
      if (now && !wantsSignIn(now.status)) this.signIns.set(id, {here: true});
      if (list) this.knowConnectors(list.connectors);
      say(how === 'timeout' ? {text: TIMEOUT} : undefined);
    });
    say({text: opened ? WAITING : BLOCKED});
  }
  onConfirmCard(event: Event): void { void this.decideCard(event, 'confirm'); }
  onDeclineCard(event: Event): void { void this.decideCard(event, 'decline'); }
  private async decideCard(event: Event, decision: CardDecision) {
    const button = (event.getSource() as Control).getDomRef() as HTMLElement, card = button.closest('cq-card')!;
    if (!await this.confirmations.decide(this.row(event).id, decision)) return;
    // The buttons are gone or were off: the focus goes to what the card says now, unless the reader moved on.
    setTimeout(() => {
      if (document.activeElement !== document.body && !card.contains(document.activeElement)) return;
      const target = button.getClientRects().length ? button : card.querySelector<HTMLElement>('.wsConfirmState');
      if (target !== button) target?.setAttribute('tabindex', '-1');
      target?.focus();
    }, 60);
  }
  onResponseCopied(): void { toast.success('Response copied.'); }
  onCopyError(): void { this.report(new Error('Could not copy the response. Check clipboard access in your browser.')); }

  // ---------------------------------------------------------------- rename, delete

  onCloseRename(): void { this.set('/rename/open', false); }
  async onSaveTitle(): Promise<void> {
    const {id, title: raw} = this.get('/rename'), title = String(raw || '').trim();
    if (!title || title.length > 120) { this.onCloseRename(); this.report(new Error('Use a title between 1 and 120 characters.')); return; }
    try {
      await request(`/chat/api/conversations/${id}`, 'PATCH', {title});
      if (id === this.get('/chat/id')) this.set('/chat/title', title);
      this.onCloseRename(); await this.loadConversations();
    } catch (e) { this.onCloseRename(); this.report(e); }
  }

  private deleteConversation(id: string) {
    this.ask('Delete this conversation?', 'Its messages and files will be deleted.', async () => {
      try {
        await request(`/chat/api/conversations/${id}`, 'DELETE');
        await this.loadConversations();
        if (id === this.get('/chat/id')) this.navigate('home');
        toast('Conversation deleted');
      } catch (e) { this.report(e); }
    }, 'Delete', true);
  }

  // ---------------------------------------------------------------- at the side

  private openSide(kind: Side) { this.set('/side', kind); this.layoutSide(); }

  /** The share of the side, by what it shows. In a narrow window the side lies over the pane and takes no share. */
  private layoutSide() {
    const kind = this.get('/side') as Side | '';
    if (!kind) return;
    const share = this.narrow.matches ? 0.01 : this.sideShares[shareOf(kind)];
    this.set('/sideMin', this.narrow.matches ? 0 : 20);
    this.set('/sideSize', share); this.set('/paneSize', 100 - share);
  }
  onSideResize(): void {
    const kind = this.get('/side') as Side | '', pane = Number(this.get('/paneSize')), side = Number(this.get('/sideSize'));
    if (!kind || this.narrow.matches || !(pane + side > 0)) return;
    this.sideShares[shareOf(kind)] = Math.round((side / (pane + side)) * 1000) / 10;
    try { localStorage.setItem(SIDE_KEY, JSON.stringify(this.sideShares)); } catch { /* A private window keeps nothing. */ }
  }
  private closeSide(focus: boolean) {
    const wasOpen = !!this.get('/side'), opener = this.sideOpener;
    if (this.get('/side') === 'dashboard') this.drawn().leave();
    this.set('/side', ''); this.set('/preview/url', 'about:blank');
    this.sideOpener = undefined;
    // After the side is gone from the page: the button that closed it takes the focus with it otherwise.
    if (wasOpen && focus) setTimeout(() => this.focusControl(opener), 60);
  }
  /** The focus goes back to what opened the side. A row that is a button holds that button in its shadow tree. */
  private focusControl(control?: Control) {
    const dom = control?.getDomRef() as HTMLElement | null;
    if (!dom) return;
    dom.focus();
    if (document.activeElement !== dom) (dom.shadowRoot?.querySelector('button, a[href]') as HTMLElement | null)?.focus();
  }
  onCloseSide(): void { this.closeSide(true); }

  onDetails(event: Event): void {
    const source = event.getSource() as Control;
    const index = Number(/\/messages\/(\d+)/.exec(source.getBindingContext()!.getPath())![1]);
    if (this.get('/side') === 'details' && this.get('/detailTab') === 'steps' && this.get('/detail/index') === index) { this.closeSide(true); return; }
    this.sideOpener = source; this.set('/detail/index', index); this.set('/detailTab', 'steps');
    this.refreshDetail(); this.openSide('details');
  }

  /** The steps and the usage of the answer the side shows. What the reader unfolded stays open. */
  private refreshDetail() {
    const index = this.get('/detail/index'), message = (this.get('/messages') || [])[index];
    if (!message || message.role !== 'assistant') { this.set('/detail', {index: -1, steps: [], worked: '', usage: []}); return; }
    for (const step of this.get('/detail/steps') || []) {
      const key = `${step.message}:${step.id}`;
      if (step.open) this.openSteps.add(key); else this.openSteps.delete(key);
    }
    this.set('/detail', {index, worked: message.worked || (message.working ? 'Working…' : ''), usage: message.usage,
      steps: message.steps.map((s: Step) => ({...s, message: message.id, open: this.openSteps.has(`${message.id}:${s.id}`)}))});
  }

  onDetailTab(): void { if (this.get('/detailTab') === 'context') void this.onRefreshContext(); }
  async onContext(event: Event): Promise<void> {
    if (this.get('/side') === 'details' && this.get('/detailTab') === 'context') { this.closeSide(true); return; }
    this.sideOpener = event.getSource() as Control;
    await this.openContext();
  }
  private async openContext() { this.set('/detailTab', 'context'); this.openSide('details'); await this.onRefreshContext(); }
  async onRefreshContext(): Promise<void> { try { await this.refreshContext(this.get('/chat/id')); } catch (e) { this.report(e); } }
  private async refreshContext(id: string) {
    if (!id) return;
    const data = await request(`/chat/api/conversations/${encodeURIComponent(id)}/context`);
    if (id === this.get('/chat/id')) this.set('/context', contextView(data));
  }
  async onToggleAttachment(event: Event): Promise<void> {
    const row = this.row(event), id = this.get('/chat/id');
    row.busy = true; this.model().refresh(true);
    try { await request(`/chat/api/conversations/${id}/context/attachments/${encodeURIComponent(row.file_id)}`, 'POST', {excluded: !row.included}); }
    catch (e) { this.report(e); }
    finally { await this.onRefreshContext(); }
  }

  private openPreview(file = '') {
    this.set('/preview', {label: 'Files and code', url: `/static/chat/workspace-preview.html?conversation=${encodeURIComponent(this.get('/chat/id'))}${file ? '&file=' + encodeURIComponent(file) : ''}`});
    this.openSide('files');
  }
  onPreviewFile(event: Event): void {
    if (Date.now() - this.menuClicked < 100) return;
    this.sideOpener = event.getSource() as Control; this.openFile(this.row(event));
  }
  /** What there is only one of opens itself; for more the renderer has a list. */
  onOpenArtifacts(event: Event): void {
    const {files, content} = this.row(event);
    this.sideOpener = event.getSource() as Control;
    if (files.length === 1 && !/```[\s\S]*```/.test(content)) this.openFile(files[0]); else this.openPreview();
  }
  private openFile(file: any) {
    if (!isDashboard(file)) { this.openPreview(file.id); return; }
    this.set('/preview/url', 'about:blank'); this.openSide('dashboard'); void this.drawn().open(file.id);
  }
  private saveDashboard(file: string, title: string) {
    const {prompt, agents} = askedFor(this.get('/messages') || [], file);
    this.dashboardForm().save({file, title, prompt, agent: this.get('/chat/agent_ref') || '', asked: agents},
      (d: Dashboard) => { toast.success('Dashboard saved.', {action: {label: 'Open', onClick: () => this.navigate('dashboard', {id: d.id})}}); });
  }

  // ---------------------------------------------------------------- agents

  private async loadAgents() {
    await this.loadCatalog();
    if (this.get('/admin')) { this.shared = await request('/admin/api/agents'); this.set('/counts/shared', this.shared.length); }
    else this.shared = this.catalog.agents;
    this.skillRows(); this.agentCards();
  }

  private agentCards() {
    const scope = this.get('/scope'), admin = this.get('/admin'), query = (this.get('/agentQuery') || '').toLowerCase();
    const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
    const cards = scope === 'shared'
      ? this.shared.map((a: any) => {
        const offered = !admin || (a.enabled && a.expose_chat);
        return {key: String(a.id ?? a.name), name: a.name, description: a.description, icon: 'robot', editable: admin, chatUsable: offered,
          ref: a.ref || `admin:${a.name}`, tier: a.tier,
          meta: [a.tier === 'advanced' ? 'Advanced' : 'Basic', admin ? count((a.skills || []).length, 'skill') : '', admin && (a.mcp_servers || []).length ? count(a.mcp_servers.length, 'connection') : ''].filter(Boolean).join(' · '),
          statusVariant: offered ? 'positive' : 'neutral', statusText: offered ? 'Offered under @ in the conversations' : a.enabled ? 'Not offered in chat' : 'Disabled'};
      })
      : this.mine.map((a: any) => ({key: String(a.id), name: a.name, description: a.description, icon: 'user-circle', editable: true, chatUsable: true, ref: a.ref, tier: a.tier,
        meta: [count((a.skills || []).length, 'skill'), (a.consults || []).length ? count(a.consults.length, 'consult') : ''].filter(Boolean).join(' · '),
        statusVariant: a.tier === 'advanced' ? 'info' : 'positive', statusText: a.tier === 'advanced' ? 'Offered with advanced tools' : 'Offered under @ in the conversations'}));
    this.set('/agentCards', cards.filter((a: any) => `${a.name} ${a.description || ''}`.toLowerCase().includes(query)));
  }

  private skillRows() { this.set('/skillRows', rows(this.personalSkills, this.catalog.skills, this.mine, this.get('/agentQuery') || '')); }

  onAgentSearch(): void { this.agentCards(); this.skillRows(); }
  onCreateAgent(): void { this.navigate('agent', {scope: this.get('/scope') === 'shared' ? 'shared' : 'mine', id: 'new'}); }
  onOpenAgent(event: Event): void {
    if (Date.now() - this.menuClicked < 100) return;
    this.navigate('agent', {scope: this.get('/scope'), id: encodeURIComponent(this.row(event).key)});
  }
  onAgentCardMenu(event: Event): void {
    const chosen = (event.getSource() as any).getValue(), card = this.row(event);
    if (chosen === 'open') this.navigate('agent', {scope: this.get('/scope'), id: encodeURIComponent(card.key)});
    else if (chosen === 'chat') this.startChat(card.ref, card.tier);
    else if (chosen === 'delete') this.deleteAgent(card.key);
  }
  onSkill(event: Event): void {
    const skill = this.row(event);
    if (skill.scope === 'mine') this.editSkill(this.personalSkills.find(s => s.id === skill.id));
    else this.set('/skill', {open: true, name: skill.name, description: skill.description || 'Shared skill'});
  }
  onCreateSkill(): void { this.editSkill(); }
  private editSkill(skill?: any) { this.skills().edit(skill, {skills: this.personalSkills, agents: this.mine}, () => this.loadAgents().catch(e => this.report(e))); }
  /** From the form of an agent: the new skill is there at once, and chosen. The rest of the form stays as it is. */
  onAddSkill(): void {
    this.skills().edit(undefined, {skills: this.personalSkills, agents: this.mine}, async saved => {
      if (!saved || !this.get('/editor')) return;
      this.set('/skillChoices', [...this.get('/skillChoices'), {...saved, scope: 'mine', label: `${saved.name} (yours)`, selected: true}]);
      this.onDirty();
      await this.loadAgents().catch(e => this.report(e));
    });
  }
  onSkillClose(): void { this.set('/skill/open', false); }

  private async openAgent(id: string, version: number) {
    const scope = this.get('/scope'), shared = scope === 'shared', admin = this.get('/admin');
    if (shared && !admin && id === 'new') throw new Error('Only an administrator can create shared agents.');
    let agent: any;
    if (id === 'new') agent = {name: '', description: '', instructions: '', model: null, model_name: null, skills: [], consults: [], connectors: null, peers: [], deep: false, enabled: true, expose_chat: true, mcp_servers: []};
    else if (!shared) agent = await request(`/chat/api/my/agents/${encodeURIComponent(id)}`);
    else if (admin) agent = await request(`/admin/api/agents/${encodeURIComponent(id)}`);
    else agent = this.catalog.agents.find((a: any) => a.name === decodeURIComponent(id));
    if (!agent) throw new Error('This agent is unavailable.');
    if (version !== this.routeVersion) return;
    this.original = structuredClone(agent);
    const saved = id !== 'new';
    this.set('/selectedRef', shared ? `admin:${agent.name}` : agent.ref || '');
    this.set('/editable', !shared || admin);
    this.set('/editor', {...agent, id: saved ? id : '', model: (shared ? agent.model_name : agent.model) || '', deep: shared ? !!agent.deep?.enabled : !!agent.deep,
      chatUsable: saved && (!shared || !admin || (agent.enabled && agent.expose_chat)),
      servers: (agent.mcp_servers || []).map((s: any) => ({...s, auth_mode: s.auth_mode || 'none'}))});
    this.set('/dirty', false);
    const skills = shared ? (admin ? await request('/admin/api/skills') : []) : [...this.catalog.skills.map((s: any) => ({...s, scope: 'admin'})), ...this.personalSkills.map(s => ({...s, scope: 'mine'}))];
    this.set('/skillChoices', skills.map((s: any) => ({...s, label: `${s.name}${shared ? '' : s.scope === 'mine' ? ' (yours)' : ' (shared)'}`, selected: shared ? agent.skills.includes(s.name) : agent.skills?.some((r: any) => r.name === s.name && r.scope === s.scope)})));
    this.set('/consultChoices', (shared ? this.shared : this.catalog.agents).filter((a: any) => a.name !== agent.name).map((a: any) => ({...a, selected: (shared ? agent.peers : agent.consults)?.includes(a.name) || false})));
  }

  onDirty(): void { this.set('/dirty', true); }
  onAddServer(): void { this.set('/editor/servers', [...this.get('/editor/servers'), {url: '', auth_mode: 'none'}]); this.onDirty(); }
  onRemoveServer(event: Event): void {
    const path = (event.getSource() as Control).getBindingContext()?.getPath() || '';
    const servers = [...this.get('/editor/servers')]; servers.splice(Number(path.split('/').at(-1)), 1);
    this.set('/editor/servers', servers); this.onDirty();
  }

  async onSaveAgent(): Promise<void> {
    if (!this.get('/editable') || this.get('/saving')) return;
    this.set('/saving', true); this.set('/error', '');
    try {
      const e = this.get('/editor'), shared = this.get('/scope') === 'shared';
      const picked = (path: string) => this.get(path).filter((x: any) => x.selected);
      const payload: any = {name: e.name, description: e.description, instructions: e.instructions,
        skills: picked('/skillChoices').map((s: any) => shared ? s.name : {scope: s.scope, name: s.name})};
      if (shared) Object.assign(payload, {expose_api: this.original.expose_api || false, api_slug: this.original.api_slug || '', run_as_principal: this.original.run_as_principal || '', run_prompt: this.original.run_prompt || '', run_timeout_seconds: this.original.run_timeout_seconds || 1800, model_name: e.model || '', mcp_servers: e.servers, enabled: e.enabled, expose_chat: e.expose_chat, peers: picked('/consultChoices').map((a: any) => a.name)});
      else Object.assign(payload, {model: e.model || null, deep: e.deep, consults: picked('/consultChoices').map((a: any) => a.name),
        // Without the list the server would open the agent to every connector of the person.
        connectors: this.original.connectors ?? null});
      const base = shared ? '/admin/api/agents' : '/chat/api/my/agents';
      const saved = await request(e.id ? `${base}/${encodeURIComponent(e.id)}` : base, e.id ? 'PUT' : 'POST', payload);
      this.set('/dirty', false);
      if (saved.reload_failed) toast.warning('Agent saved, but not active yet', {description: 'Its runtime reload failed. Check the full administration before using it.', duration: 0});
      else toast.success('Agent saved.');
      await this.loadAgents();
      await this.openAgent(String(saved.id), this.routeVersion);
      this.rewrite('agent', {scope: this.get('/scope'), id: String(saved.id)});
    } catch (e) { this.report(e); } finally { this.set('/saving', false); }
  }

  onEditorMenu(event: Event): void {
    const chosen = (event.getSource() as any).getValue();
    if (chosen === 'discard') this.ask(DISCARD[0], DISCARD[1], () => { this.set('/dirty', false); void this.openAgent(this.get('/editor/id') || 'new', this.routeVersion).catch(e => this.report(e)); }, 'Discard');
    else if (chosen === 'delete') this.deleteAgent(this.get('/editor/id'));
  }

  private deleteAgent(id: string) {
    this.ask('Delete this agent?', 'This cannot be undone. Existing conversations keep their history.', async () => {
      try {
        const base = this.get('/scope') === 'shared' ? '/admin/api/agents' : '/chat/api/my/agents';
        await request(`${base}/${encodeURIComponent(id)}`, 'DELETE');
        this.set('/dirty', false); toast('Agent deleted');
        if (this.get('/editor')) this.navigate('agents', {scope: this.get('/scope')}); else await this.loadAgents();
      } catch (e) { this.report(e); }
    }, 'Delete', true);
  }

  onUseAgent(): void {
    const go = () => this.startChat(this.get('/selectedRef'), this.get('/editor/tier'));
    if (this.get('/dirty')) this.ask('Use saved agent?', 'Discard unsaved changes and start a conversation with the saved version.', () => { this.set('/dirty', false); go(); }, 'Discard'); else go();
  }

  /** A new conversation addressed to one agent. */
  private startChat(ref: string, tier: string) {
    const name = [...this.mine, ...this.catalog.agents, ...this.shared].find((a: any) => (a.ref || `admin:${a.name}`) === ref)?.name || 'Agent';
    this.resetChat();
    this.set('/chat/agent_ref', ref); this.set('/chat/agent_name', name);
    this.set('/chat/access', tier === 'advanced' ? 'advanced' : 'basic'); this.set('/chat/advanced', tier === 'advanced');
    this.set('/nav', 'chat'); this.set('/editor', null);
    this.rewrite('home');
    void this.loadCatalog().catch(e => this.report(e));
    this.focusPrompt();
  }

  // ---------------------------------------------------------------- questions

  private ask(title: string, message: string, action: () => void, label = 'Continue', destructive = false) {
    this.pending = action; this.set('/confirm', {open: true, title, message, action: label, destructive});
  }
  onConfirm(): void { this.set('/confirm/open', false); const action = this.pending; this.pending = undefined; action?.(); }
  onCancelConfirm(): void { this.pending = undefined; this.set('/confirm/open', false); }
  onDismissError(): void { this.set('/error', ''); }
  onReload(): void { window.location.reload(); }
}
