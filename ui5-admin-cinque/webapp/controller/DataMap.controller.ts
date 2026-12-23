import type Event from 'sap/ui/base/Event';
import { toast } from '@cinque/ui/dist/toast';
import Base from './Base';
import { MAP } from './DataCatalog.controller';
import HintsPart from './HintsPart';
import LinkPart from './LinkPart';
import type { Host } from './Part';
import { drawn, linkKey, mapQuery, sourceMap, type MapLink, type MapNode, type Places } from '../model/sourceMap';
import links from '../shared/model/dataCatalogLinks';
import { AdminError } from '../shared/service/AdminService';
import type { DataEdgeInput, DataGraph, DataLinkKind, DataNode, DataSourceDetail, DataSourceKind } from '../shared/service/dataCatalogTypes';

/** One change of the links: what goes and what comes. Turned around it is the way back. */
interface Step { drop?: DataEdgeInput; add?: DataEdgeInput }

const PLACES = 'console-map-places';
const NO_PANEL = {type: '', key: '', heading: '', about: '', purpose: '', links: [], from: '', to: '', kind: '', drawn: false, ready: false, says: ''};
const nameOf = (e: DataEdgeInput) => linkKey(e.from_id, e.to_id, e.kind);

/**
 * All sources at once, and the place where they are linked: a line drawn from
 * an entry to one of another source is a link agents see. Every change is
 * saved at once and can be taken back.
 *
 * @namespace agent.console.controller
 */
export default class DataMap extends Base {
  private open = false;
  private graph: DataGraph = {nodes: [], edges: []};
  private past: Step[] = [];
  private future: Step[] = [];
  private wait?: ReturnType<typeof setTimeout>;
  private detail?: DataSourceDetail;
  private look?: ReturnType<typeof setTimeout>;
  /** The map was made smaller for the panel, and gets its size back with the room. */
  private shrunk = false;
  private readonly host: Host = {get: path => this.get(path), set: (path, value) => this.set(path, value), refresh: () => this.model().refresh(true), text: (key, args) => this.text(key, args), ask: question => this.ask(question)};
  hints = new HintsPart(this.host, '/hints');
  link = new LinkPart(this.host, '/link');

  onInit(): void {
    this.start({nodes: [], links: [], groups: [], agent: '', agents: [{key: '', text: 'All sources'}], query: '', note: '', whole: true, moved: false, from: '', to: '', busy: false, canUndo: false, canRedo: false, panelOpen: false, panel: NO_PANEL, kinds: links.LINK_KINDS.map(key => ({key, text: this.text(`dcRelKind_${key}`)})), hints: {open: false}, link: {open: false}});
    this.onRoute(['dataSource', 'dataCatalog'], args => {
      this.set('/hints/open', false); this.set('/link/open', false); this.open = !args.id || args.id === MAP; this.choose('');
      if (this.open) { this.past = []; this.future = []; this.tell(); void this.readAgents(); void this.read().then(() => this.settle()); } else this.version++;
    });
    const before = this.component().changed.dataSource; this.component().changed.dataSource = () => { before?.(); if (this.open) void this.read(true); };
  }
  private async readAgents(): Promise<void> {
    try { this.set('/agents', [{key: '', text: 'All sources'}, ...(await this.service().listAgents()).map(a => ({key: a.name, text: `Sources of ${a.name}`}))]); } catch { /* All sources can still be shown. */ }
  }
  private read(quiet = false): Promise<void> {
    return this.load(async current => {
      const graph = await this.service().getDataGraph(mapQuery(this.get('/agent'), this.get('/query'))); if (!current()) return;
      this.graph = graph; this.draw();
      if (this.get('/panel/key') && !this.has(this.get('/panel/key'))) this.choose('');
    }, quiet);
  }
  /** Only the whole map is arranged by hand: a part of it is put in order each time. */
  private whole(): boolean { return !this.get('/agent') && !String(this.get('/query')).trim(); }
  private draw(selected: string = this.get('/panel/key')): void {
    const whole = this.whole(), places = whole ? this.places() : {}, {nodes, links: lines, groups, left} = sourceMap(this.graph, this.text, places, selected);
    this.set('/whole', whole); this.set('/moved', nodes.some(n => places[n.key]));
    this.set('/links', []); this.set('/nodes', nodes); this.set('/groups', groups); this.set('/links', lines);
    this.set('/note', left || this.graph.truncated ? `Only the first ${nodes.length} entries are shown. Search, or choose an agent, to see fewer.` : lines.some(l => l.drawn) || groups.length < 2 ? '' : 'Drag from the edge of a block to a block of another source to link the two.');
  }
  private has(key: string): boolean { return [...this.get('/nodes'), ...this.get('/links')].some((row: {key: string}) => row.key === key); }

  onFilter(event: Event): void {
    const search = (event.getSource() as any).getId().endsWith('mapSearch'); this.set(search ? '/query' : '/agent', this.value(event));
    clearTimeout(this.wait); this.wait = setTimeout(() => void this.read(true), search ? 250 : 0);
  }

  // ---------------------------------------------------------------- where things stand
  private places(): Places {
    try { const kept = JSON.parse(localStorage.getItem(PLACES) || '{}'); return Object.fromEntries(Object.entries(kept).filter(([, at]) => Array.isArray(at) && at.length === 2 && at.every(Number.isFinite))) as Places; } catch { return {}; }
  }
  /** Where the reader puts things is kept in this browser. */
  onArrange(): void {
    setTimeout(() => {
      if (!this.whole()) return;
      try { localStorage.setItem(PLACES, JSON.stringify(Object.fromEntries((this.get('/nodes') as MapNode[]).map(n => [n.key, [n.x, n.y]])))); } catch { /* A private window keeps nothing. */ }
      this.set('/moved', true);
    });
  }
  onTidy(): void { try { localStorage.removeItem(PLACES); } catch { /* Nothing was kept. */ } this.draw(); setTimeout(() => this.flow()?.fit(), 100); }
  private flow(): any { return (this.byId('flow') as any)?.getDomRef(); }
  /** Where the page slides in, the map has shown everything in the little room there was: once more when it stands. */
  private settle(): void { clearTimeout(this.look); this.look = setTimeout(() => { if (this.open && !this.get('/panelOpen')) this.flow()?.fit?.(); }, 450); }
  /** The panel takes room from the map: both ends of the chosen line stay in view, smaller where it has to be. */
  private keepInView(ends: string[]): void {
    clearTimeout(this.look); this.look = setTimeout(() => {
      const flow = this.flow(); if (!flow?.fit) return;
      ends.forEach(key => flow.reveal(key));
      this.look = setTimeout(() => {
        const place = flow.getBoundingClientRect(), blocks = ([...flow.querySelectorAll('cq-flow-node')] as any[]).filter(n => ends.includes(n.key)).map(n => n.getBoundingClientRect());
        if (blocks.some(b => b.left < place.left || b.right > place.right || b.top < place.top || b.bottom > place.bottom)) { flow.fit(); this.shrunk = true; }
      }, 100);
    }, 300);
  }

  // ---------------------------------------------------------------- what is chosen
  onSelect(): void {
    // The control writes what is selected into the rows before it tells them all.
    setTimeout(() => { const chosen = [...this.get('/nodes'), ...this.get('/links')].filter((r: {selected?: boolean}) => r.selected); this.choose(chosen.length === 1 ? chosen[0].key : ''); });
  }
  onClosePanel(): void { this.choose(''); this.draw(''); }
  private choose(key: string): void {
    if (key && key === this.get('/panel/key')) return;
    this.detail = undefined; const node = (this.get('/nodes') as MapNode[]).find(n => n.key === key), line = (this.get('/links') as MapLink[]).find(l => l.key === key);
    this.set('/panelOpen', !!(node || line)); clearTimeout(this.look);
    if (!node && !line && this.shrunk) { this.shrunk = false; this.look = setTimeout(() => this.flow()?.fit?.(), 300); }
    if (node) { this.set('/panel', {...NO_PANEL, type: 'node', key, heading: node.heading, about: `${node.description} of ${this.sourceTitle(node.source)}`}); void this.fill(node); }
    else if (line) { this.keepInView([line.from, line.to]); this.set('/panel', {...NO_PANEL, type: 'link', key, heading: 'Link', about: line.drawn ? 'Drawn by an admin' : 'Found when the sources were read', kind: line.kind, drawn: line.drawn, from: this.endOf(line.from), to: this.endOf(line.to), says: this.says(line)}); }
    else this.set('/panel', NO_PANEL);
  }
  private sourceTitle(source: string): string { return (this.get('/groups') as {key: string; heading: string}[]).find(g => g.key === source)?.heading || source; }
  private titleOf(key: string): string { return (this.get('/nodes') as MapNode[]).find(n => n.key === key)?.heading || key; }
  private endOf(key: string): string { const title = this.titleOf(key), n = (this.get('/nodes') as MapNode[]).find(x => x.key === key), source = n ? this.sourceTitle(n.source) : title; return source === title ? title : `${title}, ${source}`; }
  private says(line: MapLink): string { return line.kind === 'aggregates' ? `${this.titleOf(line.from)} adds up ${this.titleOf(line.to)}.` : line.kind === 'same_object' ? 'Both hold the same thing.' : ''; }
  private at(source: string): {kind: DataSourceKind; name: string} { const cut = source.indexOf(':'); return {kind: source.slice(0, cut) as DataSourceKind, name: source.slice(cut + 1)}; }
  private own(): DataNode | undefined {
    const d = this.detail, key = this.get('/panel/key'); return d && [...(d.entities || []).flatMap(e => [e.node, ...(e.fields || [])]), ...(d.functions || []), ...(d.query ? [d.query.node, ...(d.query.dimensions || []), ...(d.query.measures || [])] : [])].find(n => String(n.id) === key);
  }
  /** What the map does not hold: its purpose, and its links with those inside the source. */
  private async fill(node: MapNode): Promise<void> {
    const {kind, name} = this.at(node.source);
    try {
      const detail = await this.service().getDataSource(kind, name); if (this.get('/panel/key') !== node.key) return;
      this.detail = detail; const rows = links.relationRows({...detail, edges: detail.edges.filter(e => [String(e.from), String(e.to)].includes(node.key))}, this.text);
      this.set('/panel/purpose', this.own()?.purpose || ''); this.set('/panel/linkable', links.linkStarts(detail).some(s => s.key === node.key));
      const said = new Set<string>();
      // A navigation that leads both ways is one thing to the reader.
      this.set('/panel/links', rows.map(r => { const e = detail.edges.find(x => x.id === r.id)!, out = String(e.from) === node.key, key = links.relationKindKey(r.kind); return {id: r.id, title: out ? r.to : r.from, detail: [key ? this.text(key) : r.kind, r.curated ? 'drawn here' : ''].filter(Boolean).join(', '), line: linkKey(e.from, e.to, e.kind), shown: this.has(linkKey(e.from, e.to, e.kind))}; }).filter(l => { const name = `${l.title} ${l.detail}`; return !said.has(name) && !!said.add(name); }));
      this.set('/panel/ready', true);
    } catch (e) { if (this.get('/panel/key') === node.key) this.report(e); }
  }
  /** Goes from an entry to one of its lines. */
  onLine(event: Event): void { const {line, shown} = this.row(event); if (shown) { this.choose(line); this.draw(line); } }

  onDescribe(): void {
    const node = this.own(); if (!node) return;
    this.hints.start(node, this.get('/panel/about'), async (id, body) => { await this.service().updateDataHints(id, body); this.done(this.text('dcHintsSaved')); this.set('/panel/key', ''); await this.read(true); this.choose(String(id)); this.component().changed.dataCatalog?.(); });
  }
  /** The way to a link without drawing: for a keyboard, a finger, and an entry that is far away. */
  onLinkTo(): void {
    const node = (this.get('/nodes') as MapNode[]).find(n => n.key === this.get('/panel/key')); if (!node) return;
    this.link.start(this.at(node.source), [{key: node.key, text: node.heading, kind: 'entity'}], query => this.service().getDataGraph(query), async body => { await this.apply({add: body}, true); });
  }

  // ---------------------------------------------------------------- links
  onConnect(): void {
    setTimeout(() => {
      const [from, to] = [this.get('/from'), this.get('/to')].map(key => this.graph.nodes.find(n => String(n.id) === key)); if (!from || !to) return;
      if (links.sameSource(from, to)) return this.hint('Both are in the same source', 'A link joins two sources. What belongs together inside one is known from the source itself.');
      if (![from, to].every(n => links.LINK_NODE_KINDS.includes(n.kind))) return this.hint('A field cannot be linked', 'Link the entity set or the query it is in.');
      const body = drawn(from, to), there = this.graph.edges.find(e => e.kind === body.kind && [e.from, e.to].map(String).sort().join() === [body.from_id, body.to_id].map(String).sort().join());
      if (there) { const key = linkKey(there.from, there.to, there.kind); this.choose(key); this.draw(key); return; }
      void this.change({add: body});
    });
  }
  private hint(title: string, description: string): void { toast.info(title, {description}); }
  private chosen(): DataEdgeInput | undefined { const l = (this.get('/links') as MapLink[]).find(x => x.key === this.get('/panel/key')); return l?.drawn ? {from_id: Number(l.from), to_id: Number(l.to), kind: l.kind as DataLinkKind} : undefined; }
  onKind(event: Event): void { const now = this.chosen(), kind = this.value(event) as DataLinkKind; if (now && kind && kind !== now.kind) void this.change({drop: now, add: {...now, kind}}); }
  onTurn(): void { const now = this.chosen(); if (now) void this.change({drop: now, add: {from_id: now.to_id, to_id: now.from_id, kind: now.kind}}); }
  onRemove(): void {
    const now = this.chosen(); if (now) return void this.change({drop: now});
    if (this.get('/panel/type') === 'link') this.hint('This link stays', 'It was found when the sources were read. Only a link drawn here can be removed.');
  }
  onUndo(): void { const step = this.past.at(-1); if (step) void this.change({drop: step.add, add: step.drop}, 'undo'); }
  onRedo(): void { const step = this.future.at(-1); if (step) void this.change(step, 'redo'); }

  private async change(step: Step, way: '' | 'undo' | 'redo' = ''): Promise<void> {
    try { await this.apply(step, false, way); }
    catch (e) { this.report(e); this.set('/panel/key', ''); this.choose(''); const said = this.get('/error'); await this.read(true); this.set('/error', said); }
  }
  /** Sends a change. When only its first half works, that half is taken back. */
  private async apply(step: Step, fromDialog: boolean, way: '' | 'undo' | 'redo' = ''): Promise<void> {
    if (this.get('/busy')) return; this.set('/busy', true); this.set('/error', '');
    try {
      if (step.drop) await this.drop(step.drop);
      if (step.add) {
        try { await this.service().createDataEdge(step.add); }
        catch (e) { if (step.drop) await this.service().createDataEdge(step.drop).catch(() => undefined); throw e; }
      }
      if (way === 'undo') this.future.push(this.past.pop()!); else { if (way === 'redo') this.future.pop(); else this.future = []; this.past.push(step); }
      const gone = step.drop && nameOf(step.drop), {add} = step;
      this.graph.edges = [...this.graph.edges.filter(e => linkKey(e.from, e.to, e.kind) !== gone), ...(add ? [{from: add.from_id, to: add.to_id, kind: add.kind, label: '', curated: true}] : [])];
      this.tell(); this.draw(''); const key = add ? nameOf(add) : ''; this.set('/panel/key', ''); this.choose(key); this.draw(key);
      // The end may be in a source the search has left out.
      if (fromDialog && key && !this.has(key)) this.hint(this.text('dcLinkAdded'), 'It shows when both sources are on the map.');
      else if (!add && !way) this.done(this.text('dcLinkRemoved')); // A new line is seen, and its panel opens.
    } finally { this.set('/busy', false); }
  }
  /** The map does not know the id of a link: its source does. */
  private async drop(edge: DataEdgeInput): Promise<void> {
    const node = this.graph.nodes.find(n => Number(n.id) === edge.from_id)!, detail = await this.service().getDataSource(node.source_kind, node.source_name);
    const there = detail.edges.find(e => e.curated === true && linkKey(e.from, e.to, e.kind) === nameOf(edge)); if (!there) return;
    try { await this.service().deleteDataEdge(there.id); } catch (e) { if (!(e instanceof AdminError && e.status === 404)) throw e; }
  }
  private tell(): void { this.set('/canUndo', this.past.length > 0); this.set('/canRedo', this.future.length > 0); }

  onOpen(event: Event): void { this.navTo('dataSource', {id: this.row(event).source}); }
  onOpenSource(): void { const n = (this.get('/nodes') as MapNode[]).find(x => x.key === this.get('/panel/key')); if (n) this.navTo('dataSource', {id: n.source}); }
  onFull(): void { const app = this.component().app(); app.setProperty('/desk/full', !app.getProperty('/desk/full')); }
  onBack(): void { this.navTo('dataCatalog'); }
}
