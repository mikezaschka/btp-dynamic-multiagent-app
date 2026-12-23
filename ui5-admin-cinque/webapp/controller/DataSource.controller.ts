import type Event from 'sap/ui/base/Event';
import Base from './Base';
import { KINDS, MAP } from './DataCatalog.controller';
import HintsPart from './HintsPart';
import LinkPart from './LinkPart';
import type { Host } from './Part';
import { found } from '../model/found';
import dataCatalog from '../shared/model/dataCatalog';
import links from '../shared/model/dataCatalogLinks';
import { AdminError } from '../shared/service/AdminService';
import type { DataHintsUpdate, DataNode, DataSourceDetail, DataSourceKind } from '../shared/service/dataCatalogTypes';

const PLACE: Record<string, string> = {odata: 'odata-services', generic: 'odata-services', ina: 'ina-queries'};
const KIND: Record<string, string> = {entity: 'Entity set', query: 'Query', function: 'Function', field: 'Field', dimension: 'Dimension', measure: 'Measure', source: 'Source'};
const EMPTY = {id: '', title: '', imported: false, facts: [], sets: [], links: [], starts: 0, users: [], place: ''};
const list = (values?: string[]) => (values || []).join('\n');

/**
 * One source as agents find it: what they are told about it, what is in it,
 * and which other sources it belongs to. What is registered is changed on the
 * page of the service or the query; here words are added to it.
 *
 * @namespace agent.console.controller
 */
export default class DataSource extends Base {
  private detail?: DataSourceDetail;
  private readonly host: Host = {get: path => this.get(path), set: (path, value) => this.set(path, value), refresh: () => this.model().refresh(true), text: (key, args) => this.text(key, args), ask: question => this.ask(question)};
  hints = new HintsPart(this.host, '/hints');
  link = new LinkPart(this.host, '/link');

  onInit(): void {
    this.start({...EMPTY, busy: false, hints: {open: false}, link: {open: false}, question: '', agent: '', agents: [], found: [], mode: '', asking: false});
    this.onRoute(['dataSource', 'dataCatalog'], args => {
      this.hintsClosed(); if (args.id && args.id !== MAP) void this.read(String(args.id)); else this.version++;
    });
    this.component().changed.dataSource = () => { if (this.get('/id')) void this.read(this.get('/id'), true); };
  }
  private hintsClosed(): void { this.set('/hints/open', false); this.set('/link/open', false); }
  private at(): {kind: DataSourceKind; name: string} { const id = String(this.get('/id')), cut = id.indexOf(':'); return {kind: id.slice(0, cut) as DataSourceKind, name: id.slice(cut + 1)}; }

  private read(id: string, quiet = false): Promise<void> {
    if (!quiet) { for (const [key, value] of Object.entries({...EMPTY, id, found: [], mode: '', question: '', agent: ''})) this.set(`/${key}`, value); this.getView()!.getDomRef()?.scrollTo(0, 0); }
    return this.load(async current => {
      const {kind, name} = this.at(), [detail, agents] = await Promise.all([this.service().getDataSource(kind, name), this.service().listAgents().catch(() => [])]);
      if (!current()) return;
      this.detail = detail; this.set('/place', `#/${PLACE[kind]}/${name}`);
      this.set('/agents', [{key: '', text: 'All sources'}, ...agents.map(a => ({key: a.name, text: `Sources of ${a.name}`}))]);
      this.set('/users', [...detail.used_by].sort().map(user => ({name: user, id: agents.find(a => a.name === user)?.id || 0})));
      this.show();
    }, quiet);
  }
  private show(): void {
    const d = this.detail!, {kind, name} = this.at(), source = d.source;
    this.set('/imported', !!source); this.set('/title', source ? dataCatalog.displayName(source) : name); this.set('/kindText', KINDS[kind].replace(/ies$/, 'y').replace(/s$/, ''));
    this.set('/facts', source ? [['Use it for', source.purpose], ['Not for', source.not_for], ['Other words', (source.synonyms || []).join(', ')], ['Example questions', list(source.examples)]].map(([label, value]) => ({label, value: value || 'Nothing written yet'})) : []);
    // Its fields are put on the page when an entry is opened: a service can have hundreds.
    const open = new Set((this.get('/sets') as {id: string; open: boolean}[]).filter(s => s.open).map(s => s.id));
    this.set('/sets', this.groups().map(({node, members}) => { const id = String(node.id), isOpen = open.has(id); return {id, node, title: dataCatalog.displayName(node), open: isOpen, about: [KIND[node.kind], members.length ? `${members.filter(m => m.readable).length} of ${members.length} readable` : '', node.label && node.label !== node.name ? node.name : ''].filter(Boolean).join(', '), purpose: node.purpose, rows: isOpen ? this.rows(members) : []}; }));
    this.set('/starts', links.linkStarts(d).length);
    this.set('/links', links.relationRows(d, key => this.text(key)).map(r => ({...r, title: `${r.from} – ${r.to}`, detail: [this.said(r.kind), r.label, r.curated ? 'added here' : ''].filter(Boolean).join(', ')})));
  }
  private said(kind: string): string { const key = links.relationKindKey(kind); return key ? this.text(key) : kind; }
  private groups(): {node: DataNode; members: DataNode[]}[] {
    const d = this.detail!;
    return [...(d.entities || []).map(e => ({node: e.node, members: e.fields || []})), ...(d.functions || []).map(node => ({node, members: []})),
      ...(d.query ? [{node: d.query.node, members: [...(d.query.dimensions || []), ...(d.query.measures || [])]}] : [])];
  }
  private rows(members: DataNode[]) {
    return members.map(node => ({node, id: String(node.id), title: dataCatalog.displayName(node), readable: node.readable, detail: [node.label && node.label !== node.name ? node.name : '', node.kind === 'field' ? node.type_name?.replace('Edm.', '') : KIND[node.kind], node.unit && `in ${node.unit}`, node.is_key && 'key', node.writable && 'can be written', node.purpose].filter(Boolean).join(', ')}));
  }
  onSet(event: Event): void {
    const source = event.getSource() as any, path = this.path(event), row = this.row(event); if (!row) return;
    setTimeout(() => { const open = !!source.getOpen(); this.set(`${path}/open`, open); if (open) this.set(`${path}/rows`, this.rows(this.groups().find(g => String(g.node.id) === row.id)?.members || [])); });
  }

  // ---------------------------------------------------------------- what agents are told
  onHints(): void { const s = this.detail?.source; if (s) this.edit(s); }
  onEntry(event: Event): void { this.edit(this.row(event).node); }
  private edit(node: DataNode): void {
    this.hints.start(node, node.kind === 'source' ? '' : [KIND[node.kind], node.name].join(' '), async (id, body) => { this.take(await this.service().updateDataHints(id, body)); this.done(this.text('dcHintsSaved')); });
  }
  /** Whether agents may read a field here. It can be narrowed, never opened further than it is registered. */
  async onReadable(event: Event): Promise<void> {
    const {node} = this.row(event) as {node: DataNode}, body: DataHintsUpdate = {readable: !!(event.getSource() as any).getChecked()};
    try { this.take(await this.service().updateDataHints(node.id, body)); } catch (e) { this.take(node); this.report(e); }
  }
  /** Puts one entry in the place of what was read before. */
  private take(node: DataNode): void {
    const d = this.detail!, same = (n: DataNode) => n.id === node.id ? node : n;
    if (d.source) d.source = same(d.source);
    d.entities?.forEach(e => { e.node = same(e.node); e.fields = (e.fields || []).map(same); }); d.functions = d.functions?.map(same);
    if (d.query) { d.query.node = same(d.query.node); d.query.dimensions = (d.query.dimensions || []).map(same); d.query.measures = (d.query.measures || []).map(same); }
    this.show(); this.component().changed.dataCatalog?.();
  }

  // ---------------------------------------------------------------- links
  onAddLink(): void {
    this.link.start(this.at(), links.linkStarts(this.detail!), query => this.service().getDataGraph(query), async body => {
      const edge = await this.service().createDataEdge(body); this.detail!.edges = [...this.detail!.edges, edge]; this.show(); this.done(this.text('dcLinkAdded'));
    });
  }
  onRemoveLink(event: Event): void {
    const {id, from, to, kind} = this.row(event);
    this.ask({title: this.text('dcLinkRemoveTitle'), message: this.text('dcLinkRemoveConfirm', [from, this.said(kind), to]), action: 'Remove', destructive: true, go: () => void this.removeLink(id)});
  }
  private async removeLink(id: string | number): Promise<void> {
    try { await this.service().deleteDataEdge(id); this.done(this.text('dcLinkRemoved')); }
    catch (e) { if (!(e instanceof AdminError && e.status === 404)) return this.report(e); this.done(this.text('dcLinkAlreadyRemoved')); }
    this.detail!.edges = this.detail!.edges.filter(e => String(e.id) !== String(id)); this.show();
  }

  // ---------------------------------------------------------------- try it
  async onAsk(): Promise<void> {
    const question = String(this.get('/question')).trim(); if (!question || this.get('/asking')) return;
    this.set('/asking', true); const id = this.get('/id');
    try { const answer = await this.service().searchDataCatalog(question, this.get('/agent') || undefined); if (id === this.get('/id')) { this.set('/mode', found.said(answer)); this.set('/found', found.rows(answer)); } }
    catch (e) { this.report(e); } finally { this.set('/asking', false); }
  }
  async onRead(): Promise<void> {
    this.set('/busy', true); const {kind, name} = this.at();
    try { const r = await this.service().rebuildDataCatalog({kind, name}); this.done(this.text('dcRebuilt', [r.imported, r.removed, r.vectors])); await this.read(`${kind}:${name}`, true); this.component().changed.dataCatalog?.(); }
    catch (e) { this.report(e); } finally { this.set('/busy', false); }
  }
  onFull(): void { const app = this.component().app(); app.setProperty('/desk/full', !app.getProperty('/desk/full')); }
  onBack(): void { this.navTo('dataCatalog'); }
}
