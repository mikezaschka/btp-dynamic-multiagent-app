import type Event from 'sap/ui/base/Event';
import FormPage from './FormPage';
import { troubles } from '../model/health';
import { build, defaultMode, fieldsFor, modeOptions, newlyAllowed, REMOTE, serverView, typeOf, typeOptions, type Lists } from '../model/server';
import { duration, short, statusText, variant, when } from '../model/show';
import bitbucketEntry from '../shared/model/bitbucketEntry';
import hanaEntry from '../shared/model/hanaEntry';
import inaEntry from '../shared/model/inaEntry';
import invokeSettings from '../shared/model/invokeSettings';
import odataCatalog from '../shared/model/odataCatalog';
import odataEntry from '../shared/model/odataEntry';
import validators, { validateDeep } from '../shared/model/validators';
import { AdminError } from '../shared/service/AdminService';
import { DEEP_DEFAULTS, type Agent as AgentRow, type AgentInput, type AuthMode, type McpServer } from '../shared/service/types';

const KEYS = ['name', 'description', 'instructions', 'mcp_servers', 'enabled', 'expose_chat', 'tier', 'share_tools', 'channel_safe', 'expose_api', 'api_slug', 'run_as_principal', 'run_prompt', 'expose_invoke', 'expose_joule', 'model_name'] as const;
const EMPTY: AgentInput = {name: '', description: '', instructions: '', mcp_servers: [], skills: [], enabled: true, expose_chat: true, tier: 'basic', share_tools: false, channel_safe: false, expose_api: false, api_slug: '', run_as_principal: '', run_prompt: '', run_timeout_seconds: 1800, peers: [], model_name: '', expose_invoke: false, expose_joule: false, result_schema: null, invoke_limits: null};
/** The sections of the configuration, in their order on the page. */
const PARTS = {general: 'Basics', instructions: 'Instructions', tools: 'Tools', skills: 'Skills and peers', access: 'Access', automation: 'Automation', deep: 'Deep work'};
/** The section a refused field is in. */
const TAB: Record<string, string> = {name: 'general', description: 'general', instructions: 'instructions', model_name: 'general', mcp_servers: 'tools', skills: 'skills', peers: 'skills', tier: 'access', expose_chat: 'access', share_tools: 'access', channel_safe: 'access', expose_joule: 'access', deep: 'deep', max_subagents: 'deep', subagent_max_depth: 'deep'};
/** Who can call an agent, as short labels. */
const reachOf = (a: AgentInput): {text: string; variant: string}[] => ([
  [a.tier === 'advanced', 'Advanced', 'outline'], [a.expose_chat, 'Chat', 'secondary'], [a.expose_api, 'Run endpoint', 'secondary'], [a.expose_invoke, 'Invoke API', 'secondary'],
  [a.expose_joule, 'Joule', 'secondary'], [a.share_tools, 'Shares tools', 'outline'], [a.channel_safe, 'Safe for channels', 'outline']
] as [boolean, string, string][]).filter(([on]) => on).map(([, text, variant]) => ({text, variant}));
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** @namespace agent.console.controller */
export default class Agent extends FormPage {
  private others: AgentRow[] = [];
  private lists: Lists = {services: [], queries: [], servers: []};
  private serverStored: Record<string, any> = {};

  onInit(): void {
    this.start({id: 0, title: '', notice: '', tab: 'overview', fresh: false, reveal: {run: false, invoke: false}, sections: Object.entries(PARTS).map(([id, label]) => ({target: this.createId(`part-${id}`), label})), overview: {tools: [], skills: [], peers: [], reach: [], model: ''}, agent: {...EMPTY, deep: {...DEEP_DEFAULTS}}, stored: null, errors: {}, invoke: {}, models: [], skills: [], peers: [], servers: [], activity: {runs: [], used: '', signins: []},
      server: {open: false, index: -1, type: REMOTE, types: typeOptions(this.text), modes: [], fields: []}});
    this.onRoute(['agent', 'agents'], args => {
      this.set('/server/open', false); // A dialog closes with the agent it belongs to.
      if (args.id) void this.read(args.id, args['?query']?.from); else this.version++;
    });
  }

  private read(id: string, from?: string): Promise<void> {
    this.set('/fresh', id === 'new'); this.set('/tab', id === 'new' ? 'config' : 'overview'); this.set('/errors', {}); this.set('/notice', '');
    this.set('/id', 0); this.set('/title', ''); this.set('/stored', null); this.set('/reveal', {run: false, invoke: false}); this.getView()!.getDomRef()?.scrollTo(0, 0);
    return this.load(async current => {
      const source = id === 'new' ? from : id, s = this.service();
      const [agent, agents, skills, models, services, queries] = await Promise.all([
        source ? s.getAgent(Number(source)) : Promise.resolve(copy(EMPTY) as AgentRow), s.listAgents(), s.listSkills(), s.getModel(),
        s.listODataServices().catch(() => []), s.listInaQueries().catch(() => [])]);
      if (!current()) return;
      const fresh = id === 'new';
      this.others = agents.filter(a => fresh || a.id !== agent.id);
      this.lists = {services: services.map(x => ({key: x.name, text: x.title || x.name, description: x.name})), queries: queries.map(x => ({key: x.name, text: x.title || x.name, description: x.name})), servers: []};
      this.set('/models', [{key: '', text: `Default (${models.model_name || models.default})`}, ...[...new Set([...models.available, ...(agent.model_name ? [agent.model_name] : [])])].map(m => ({key: m, text: m}))]);
      if (fresh && from) {
        agent.name = `${agent.name}-copy`; agent.api_slug = ''; agent.expose_api = agent.expose_invoke = agent.expose_joule = false;
        const secrets = agent.mcp_servers.filter(m => (m.oauth as any)?.has_client_secret);
        secrets.forEach(m => { delete (m.oauth as any).has_client_secret; });
        this.set('/notice', `A copy, not saved yet. Its API slug and what needs one are left out${secrets.length ? ', and stored client secrets have to be entered again' : ''}.`);
      }
      this.set('/id', fresh ? 0 : agent.id);
      this.fill(agent, skills);
      if (!fresh) void this.readActivity(agent, current);
    });
  }

  private fill(agent: AgentRow, skills = this.get('/skills') as {name: string; description: string}[]): void {
    this.set('/title', agent.name); this.set('/stored', copy(agent));
    this.set('/agent', {...Object.fromEntries(KEYS.map(k => [k, copy(agent[k] ?? EMPTY[k])])), run_timeout_seconds: String(agent.run_timeout_seconds), deep: {...DEEP_DEFAULTS, ...agent.deep, max_subagents: String(agent.deep?.max_subagents ?? DEEP_DEFAULTS.max_subagents), subagent_max_depth: String(agent.deep?.subagent_max_depth ?? DEEP_DEFAULTS.subagent_max_depth)}});
    const invoke = invokeSettings.toForm(agent.result_schema, agent.invoke_limits);
    this.set('/invoke', {...invoke, media: invoke.mediaTypes.join(',')});
    const choices = (all: {name: string; description: string}[], chosen: string[]) => [
      ...all.map(x => ({name: x.name, description: x.description, about: short(x.description), on: chosen.includes(x.name)})),
      ...chosen.filter(n => !all.some(x => x.name === n)).map(n => ({name: n, description: '', about: 'Not found any more. Untick it to remove it.', on: true}))].sort((a, b) => a.name.localeCompare(b.name));
    this.set('/skills', choices(skills, agent.skills)); this.set('/peers', choices(this.others, agent.peers));
    this.showServers(); this.keep(this.form()); this.summary();
  }
  private showServers(errors: Record<number, string> = {}): void {
    this.set('/servers', (this.get('/agent/mcp_servers') as McpServer[]).map((s, i) => ({...serverView(s, this.text), error: errors[i] || ''})));
  }
  /** What the form holds; also what says whether it was changed. */
  private form() {
    // The stored order is kept: it is the order the agent reads them in.
    const on = (path: string, stored: string[]) => {
      const names = (this.get(path) as {name: string; on: boolean}[]).filter(x => x.on).map(x => x.name);
      return [...stored.filter(n => names.includes(n)), ...names.filter(n => !stored.includes(n))];
    };
    return {agent: this.get('/agent'), invoke: this.get('/invoke'), skills: on('/skills', this.get('/stored/skills') || []), peers: on('/peers', this.get('/stored/peers') || [])};
  }
  onEdit(): void { setTimeout(() => { this.compare(this.form()); this.summary(); }); }
  /** The overview: what the form holds now, to read. */
  private summary(): void {
    const chosen = (path: string) => (this.get(path) as {name: string; description: string; on: boolean}[]).filter(x => x.on).map(x => ({title: x.name, detail: x.description}));
    const model = (this.get('/models') as {key: string; text: string}[]).find(m => m.key === this.get('/agent/model_name'));
    this.set('/overview', {tools: (this.get('/servers') as {title: string; icon: string; may: string}[]).map(t => ({title: t.title, icon: t.icon, detail: t.may ? `May: ${t.may}` : ''})),
      skills: chosen('/skills'), peers: chosen('/peers'), reach: reachOf(this.get('/agent')), model: model?.text || this.get('/agent/model_name')});
  }

  private async readActivity(agent: AgentRow, current: () => boolean): Promise<void> {
    const s = this.service();
    const [runs, used, signins, health] = await Promise.allSettled([s.listRuns({agentId: agent.id, limit: 10}), s.getAgentWhereUsed(agent.id), s.agentCredentials(agent.id), s.credentialHealth()]);
    if (!current()) return;
    const failed = 'This could not be read.';
    this.set('/activity', {
      trouble: health.status === 'fulfilled' ? (troubles(health.value).get(agent.name) || []).join('\n') : '',
      runs: runs.status === 'fulfilled' ? runs.value.map(r => ({id: r.id, when: when(r.started_at), summary: r.error || r.summary || (r.status === 'running' ? '' : duration(r.started_at, r.finished_at)), variant: variant(r.status), statusText: statusText(r.status)})) : [],
      used: used.status === 'rejected' ? failed : [...used.value.peers.map(p => `Peer of ${p.name}`), ...used.value.workflows.map(w => `Workflow ${w.name}, ${w.steps.length === 1 ? 'one step' : `${w.steps.length} steps`}`)].join('\n') || 'No other agent and no workflow uses it.',
      signins: signins.status === 'rejected' ? [] : signins.value.filter(c => c.needs_token).map(c => {
        const good = c.token_state === 'valid' || c.token_state === 'refreshable';
        return {title: serverView({url: c.url, auth_mode: c.auth_mode}, this.text).title, detail: c.expires_at ? `Until ${when(c.expires_at)}` : '', state: good ? 'Signed in' : c.token_state === 'expired' ? 'Expired' : 'Not signed in', variant: good ? 'positive' : 'critical', login: good ? '' : c.login_url};
      })
    });
  }
  onSignIn(event: Event): void {
    const url = String(this.row(event).login);
    // Only our own sign-in page or an https address, never a script.
    if (url.startsWith('/') || url.startsWith('https://') || url.startsWith(location.origin)) window.open(url, '_blank', 'noopener');
  }

  // ---------------------------------------------------------------- tools
  onAddServer(): void { this.openServer(-1, {url: '', auth_mode: 'jwt'}); }
  onEditServer(event: Event): void { const i = this.index(event); this.openServer(i, this.get(`/agent/mcp_servers/${i}`)); }
  onRemoveServer(event: Event): void {
    const servers = copy(this.get('/agent/mcp_servers')) as McpServer[]; servers.splice(this.index(event), 1);
    this.set('/agent/mcp_servers', servers); this.showServers(); this.onEdit();
  }
  private openServer(index: number, server: McpServer): void {
    const type = typeOf(server.url), servers = this.get('/agent/mcp_servers') as McpServer[];
    this.lists.servers = servers.filter(s => typeOf(s.url) === REMOTE && (s.auth_mode === 'oauth2' || s.auth_mode === 'jwt')).map(s => ({key: s.url, text: s.url}));
    this.serverStored = copy((server.oauth || {}) as Record<string, any>);
    this.set('/server', {...this.get('/server'), open: true, index, type, url: type === REMOTE ? server.url : '', error: '', urlError: ''});
    this.formOf(type, server.auth_mode, index === -1);
  }
  private formOf(type: string, mode: AuthMode, fresh: boolean): void {
    const types = this.get('/server/types') as {key: string; description: string}[];
    const modes = modeOptions(type, this.text);
    if (!modes.some(m => m.key === mode)) mode = defaultMode(type);
    this.set('/server/about', types.find(t => t.key === type)?.description || '');
    this.set('/server/modes', modes); this.set('/server/mode', mode); this.set('/server/error', '');
    this.setFields('/server/fields', fieldsFor(type, mode, this.serverStored, this.lists, this.text, fresh));
  }
  onServerType(event: Event): void {
    const type = this.value(event); this.serverStored = {};
    this.set('/server/type', type); this.formOf(type, defaultMode(type), true);
  }
  onServerMode(event: Event): void { this.formOf(this.get('/server/type'), this.value(event) as AuthMode, true); }
  onServerCancel(): void { this.set('/server/open', false); }
  onServerOk(): void {
    const s = this.get('/server'); this.set('/server/error', ''); this.set('/server/urlError', '');
    const {entry, error, field} = build(s.type, s.url, s.mode, s.fields, this.serverStored);
    if (!entry) {
      if (field === 'url') this.set('/server/urlError', error); else if (!this.mark('/server/fields', field, error!)) this.set('/server/error', error);
      return;
    }
    const servers = copy(this.get('/agent/mcp_servers')) as McpServer[];
    if (s.index === -1) servers.push(entry); else servers[s.index] = entry;
    const at = s.index === -1 ? servers.length - 1 : s.index, problem = validators.validateServers(servers)[at];
    if (problem) { this.set('/server/error', problem); return; }
    this.set('/agent/mcp_servers', servers); this.showServers(); this.set('/server/open', false); this.onEdit();
  }

  // ---------------------------------------------------------------- saving
  private refuse(part: string, text: string, errors: Record<string, string> = {}): void {
    this.set('/error', text); this.set('/errors', errors); this.lead(part, Object.keys(errors).length > 0);
  }
  /** Shows a section of the configuration: at the first field in it that is refused, else at its head. */
  private lead(part: string, refused = false): void {
    this.set('/tab', 'config'); if (part === 'automation' && Object.keys(this.get('/errors')).length) this.set('/reveal', {run: true, invoke: true});
    // Once the tab, the fields and their messages are drawn: a slow computer takes more than a frame for that.
    const id = String(this.createId(`part-${part}`)), until = performance.now() + 1000;
    const look = () => {
      const field = Array.from(document.getElementById(id)?.querySelectorAll<HTMLElement>('cq-field') || []).find(f => (f as any).error && f.checkVisibility());
      if (!field && refused && performance.now() < until) { requestAnimationFrame(look); return; }
      if (!field) { (this.byId('sections')?.getDomRef() as any)?.show(id); return; }
      field.scrollIntoView({block: 'center'}); (field.firstElementChild as HTMLElement | null)?.focus({preventScroll: true});
    };
    requestAnimationFrame(() => requestAnimationFrame(look));
  }
  /** The body of the save, or nothing when the form cannot be sent. */
  private body(): AgentInput | undefined {
    const {agent, invoke, skills, peers} = copy(this.form());
    this.set('/errors', {}); this.set('/error', '');
    const missing = Object.fromEntries(([['name', 'Give the agent a name.'], ['description', 'Describe what the agent is for.'], ['instructions', 'Write instructions for the agent.']] as const).filter(([k]) => !agent[k].trim()));
    if (Object.keys(missing).length) { this.refuse(TAB[Object.keys(missing)[0]], Object.values(missing)[0], missing); return; }
    const wrong = validators.validateServers(agent.mcp_servers), first = Object.values(wrong)[0];
    if (first) { this.showServers(wrong); this.refuse('tools', first); return; }
    const data = {...agent, skills, peers, run_timeout_seconds: Number(agent.run_timeout_seconds), deep: {...agent.deep, max_subagents: Number(agent.deep.max_subagents), subagent_max_depth: Number(agent.deep.subagent_max_depth)}} as AgentInput;
    const approver = validators.approverProblem(data, this.others, this.get('/stored/name'));
    if (approver) {
      this.refuse(approver.rule === 'chat' ? 'access' : 'skills', {chat: 'An agent that approves pull requests cannot be available in chat.', peerOf: `This agent approves pull requests, so it cannot be a peer of ${approver.names.join(', ')}.`, peers: `These peers approve pull requests and cannot be called by an agent: ${approver.names.join(', ')}.`}[approver.rule]);
      return;
    }
    const deep = validateDeep(data.deep);
    if (Object.keys(deep).length) { this.refuse('deep', Object.values(deep)[0], deep); return; }
    const parsed = invokeSettings.fromForm({...invoke, mediaTypes: String(invoke.media || '').split(',').filter(Boolean)});
    const refusals = Object.fromEntries(Object.entries(parsed.errors).map(([k, r]) => [k, this.text(r!.key, r!.args)]));
    if (Object.keys(refusals).length) { this.refuse('automation', Object.values(refusals)[0], refusals); return; }
    return {...data, result_schema: parsed.result_schema, invoke_limits: parsed.invoke_limits, mcp_servers: hanaEntry.explicit(inaEntry.explicit(odataEntry.explicit(data.mcp_servers)))};
  }
  async onSave(): Promise<void> {
    const body = this.body(); if (!body) return;
    this.set('/saving', true);
    const opens = await this.opens(body);
    this.set('/saving', false);
    if (opens.length) this.ask({title: 'This gives the agent more rights', message: `After this save the agent can, without asking anybody:\n\n${opens.map(l => `• ${l}`).join('\n')}`, action: 'Save', go: () => void this.send(body)});
    else await this.send(body);
  }
  /** What the agent may do after this save and not before. */
  private async opens(body: AgentInput): Promise<string[]> {
    const before = (this.get('/id') ? this.get('/stored/mcp_servers') : []) as McpServer[], lines = newlyAllowed(before, body.mcp_servers, this.text);
    const given = odataEntry.newlyGiven(odataEntry.entryOf(before), odataEntry.entryOf(body.mcp_servers));
    for (const name of given.services) {
      try {
        const service = await this.service().getODataService(name);
        const writes = odataCatalog.writeSummary(service.definition, service.kind);
        lines.push(`${service.title || name}: ${writes.length ? writes.join(', ') : 'no write is enabled today; later ones are included'}`);
      } catch { lines.push(`${name}: change data (what exactly could not be read)`); }
    }
    for (const ask of bitbucketEntry.approvalsToAsk(before, body.mcp_servers)) {
      lines.push(`Bitbucket: approve pull requests to ${ask.branch} in ${ask.repositories.length ? ask.repositories.join(', ') : `every repository of ${ask.workspace}`}${ask.requireGreenBuilds ? ', when all builds are successful' : ', whatever the builds say'}`);
    }
    return lines;
  }
  private async send(body: AgentInput): Promise<void> {
    const id = this.get('/id'); this.set('/saving', true);
    try {
      const saved = await this.service().upsertAgent(body, id || undefined);
      this.outcome(`${saved.name} saved`, saved);
      this.set('/id', saved.id); this.set('/fresh', false); this.set('/notice', ''); this.fill(saved); this.component().changed.agents?.();
      if (!id) this.navTo('agent', {id: saved.id}, true);
    } catch (e) {
      const fields = e instanceof AdminError ? e.fieldErrors : {}, key = Object.keys(fields)[0]?.split(/[.[]/)[0];
      this.report(e);
      if (key) { this.set('/errors', fields); this.lead(TAB[key] || 'automation', true); }
    } finally { this.set('/saving', false); }
  }

  onTab(event: Event): void { this.set('/tab', this.value(event)); }
  onPart(event: Event): void { this.lead((event.getSource() as any).data('at')); }
  onDiscard(): void {
    if (this.get('/fresh')) return this.onBack();
    this.ask({title: 'Discard changes?', message: 'The agent goes back to what is saved.', action: 'Discard', destructive: true,
      go: () => { this.set('/errors', {}); this.set('/error', ''); this.fill(copy(this.get('/stored'))); }});
  }
  onFull(): void { const app = this.component().app(); app.setProperty('/desk/full', !app.getProperty('/desk/full')); }
  onMore(event: Event): void {
    const id = this.get('/id'), name = this.get('/title');
    switch (this.value(event)) {
      case 'run': return void this.onRun();
      case 'copy': return this.navTo('agent', {id: 'new', '?query': {from: String(id)}});
      case 'delete': this.ask({title: `Delete ${name}?`, message: 'The agent and its settings are removed. Its past runs stay.', action: 'Delete', destructive: true, go: () => void this.remove(id, name)});
    }
  }
  private async remove(id: number, name: string): Promise<void> {
    try {
      this.outcome(`${name} deleted`, await this.service().deleteAgent(id));
      this.component().discard(); this.component().changed.agents?.(); this.navTo('agents', {}, true);
    } catch (e) { this.report(e); }
  }
  onBack(): void { this.navTo('agents'); }
  async onMe(): Promise<void> {
    try { this.set('/agent/run_as_principal', (await this.service().whoami()).principal); this.onEdit(); } catch (e) { this.report(e); }
  }
  async onRun(): Promise<void> {
    try { const {run_id} = await this.service().runNow(this.get('/id')); this.navTo('run', {id: run_id}); } catch (e) { this.report(e); }
  }
}
