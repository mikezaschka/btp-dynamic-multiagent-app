import type Event from 'sap/ui/base/Event';
import Part, { type Host } from './Part';
import links, { LINK_KINDS, type LinkCandidate, type LinkStart } from '../shared/model/dataCatalogLinks';
import { AdminError } from '../shared/service/AdminService';
import type { DataEdgeInput, DataGraph } from '../shared/service/dataCatalogTypes';

const SAYS: Record<string, string> = {same_object: 'Both hold the same thing', aggregates: 'The first adds up the second'};
/** More are not listed: a search finds the rest. */
const FEW = 30;

/** A new link from an entry of this source to one of another source. */
export default class LinkPart extends Part {
  protected readonly leaving = 'The link is not added.';
  private source!: {kind: string; name: string};
  private find!: (query: string) => Promise<DataGraph>;
  private send!: (body: DataEdgeInput) => Promise<void>;
  private asked = 0;

  constructor(host: Host, at: string) { super(host, at); }

  start(source: {kind: string; name: string}, starts: LinkStart[], find: LinkPart['find'], send: LinkPart['send']): void {
    this.source = source; this.find = find; this.send = send;
    this.host.set(this.at, {open: false, starts, kinds: LINK_KINDS.map(key => ({key, text: SAYS[key]})), from: starts[0]?.key || '', kind: LINK_KINDS[0], q: '', to: '', candidates: [], note: '', error: '', saving: false});
    this.begin(); void this.search('');
  }
  protected now(): object { return {to: this.get('/to')}; }
  private async search(q: string): Promise<void> {
    const mine = ++this.asked;
    try {
      const graph = await this.find(links.linkQuery(q)), all = links.linkCandidates(graph, this.source); if (mine !== this.asked) return;
      this.set('/candidates', all.slice(0, FEW).map((c: LinkCandidate) => ({key: String(c.id), title: c.title, detail: c.subtitle, on: false}))); this.set('/to', '');
      this.set('/note', !all.length ? this.host.text('dcLinkNoCandidates') : all.length > FEW || graph.truncated ? this.host.text('dcLinkCapped') : '');
    } catch (e) { if (mine === this.asked) this.set('/error', e instanceof AdminError && e.detail || this.host.text('dcLinkSearchFailed')); }
  }
  onSearch = (event: Event): void => { this.set('/error', ''); void this.search(String((event.getSource() as any).getValue())); };
  onPick = (event: Event): void => {
    const {key} = this.row(event); this.set('/to', key); this.set('/error', '');
    this.set('/candidates', (this.get('/candidates') as {key: string}[]).map(c => ({...c, on: c.key === key})));
  };
  onApply = async (): Promise<void> => {
    const {from, to, kind, saving} = this.host.get(this.at); if (!from || !to || saving) return;
    this.set('/saving', true); this.set('/error', '');
    try { await this.send({from_id: Number(from), to_id: Number(to), kind}); this.end(); }
    catch (e) { this.set('/error', e instanceof AdminError && e.detail || this.host.text('dcLinkAddFailed')); }
    finally { this.set('/saving', false); }
  };
}
