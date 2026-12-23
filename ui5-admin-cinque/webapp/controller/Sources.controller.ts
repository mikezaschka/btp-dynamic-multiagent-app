import type Event from 'sap/ui/base/Event';
import Base from './Base';

/** @namespace agent.console.controller */
export default class Sources extends Base {
  onInit(): void { this.start({rows: [], found: [], question: '', mode: '', asking: false}); this.onRoute(['sources'], () => void this.read()); }
  private read(): Promise<void> {
    return this.load(async current => {
      const [services, queries, agents] = await Promise.all([this.service().listODataServices(), this.service().listInaQueries(), this.service().listAgents()]);
      if (!current()) return;
      const users = (key: 'services' | 'queries', name: string) => agents.filter(a => a.mcp_servers.some(s => ((s.oauth as any)?.[key] || []).includes(name))).map(a => a.name).join(', ');
      this.set('/rows', [
        ...services.map(s => ({key: `o:${s.name}`, name: s.name, ina: false, href: `#/odata-services/${s.name}`, title: s.title || s.name, kindText: s.kind === 'generic' ? 'SAP data service' : 'OData service', destination: s.destination, user_context: s.user_context, enabled: s.enabled, users: users('services', s.name)})),
        ...queries.map(q => ({key: `i:${q.name}`, name: q.name, ina: true, href: `#/ina-queries/${q.name}`, title: q.title || q.name, kindText: q.described ? 'Analytical query' : 'Analytical query, not described yet', destination: q.destination, user_context: q.user_context, enabled: q.enabled, users: users('queries', q.name)}))
      ].map(r => ({...r, testing: false, ok: true, result: ''})).sort((a, b) => a.title.localeCompare(b.title)));
    }, this.get('/rows').length > 0);
  }
  /** One small read as the source is registered. The answer holds no data, only whether it worked. */
  async onTest(event: Event): Promise<void> {
    const key = this.row(event).key, at = () => (this.get('/rows') as any[]).findIndex(r => r.key === key), put = (values: object) => { const i = at(); if (i >= 0) this.set(`/rows/${i}`, {...this.get(`/rows/${i}`), ...values}); };
    const {name, ina} = this.row(event); put({testing: true, result: ''});
    try {
      const r = ina ? await this.service().testInaQuery(name) : await this.service().testODataService(name);
      put({ok: r.ok, result: r.ok ? `It answered in ${r.duration_ms} ms.` : `It did not work${r.status ? ` (status ${r.status})` : ''}.`});
    } catch (e: any) { if (e?.status === 401) this.report(e); else put({ok: false, result: this.message(e)}); }
    finally { put({testing: false}); }
  }
  async onSearch(): Promise<void> {
    this.set('/asking', true);
    try {
      const {candidates, mode} = await this.service().searchDataCatalog(String(this.get('/question')).trim());
      this.set('/mode', candidates.length ? `Ranked by ${mode === 'vector' ? 'meaning' : 'words'}, best first.` : 'No source fits this question.');
      this.set('/found', candidates.map(c => ({title: c.label || c.name, detail: [c.source_name, c.purpose, c.not_for && `Not for: ${c.not_for}`].filter(Boolean).join('. ')})));
    } catch (e) { this.report(e); } finally { this.set('/asking', false); }
  }
}
