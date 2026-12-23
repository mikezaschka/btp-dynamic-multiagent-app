import type Event from 'sap/ui/base/Event';
import Desk from './Desk';
import dataCatalog from '../shared/model/dataCatalog';
import type { DataSourceSummary } from '../shared/service/dataCatalogTypes';

/** The kinds of source, in the order of the list. */
export const KINDS = {odata: 'OData services', generic: 'SAP data services', ina: 'Analytical queries'} as const;
/** The address of the map where there is no room beside the list; with room it stands there while no source is open. */
export const MAP = 'map';
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/**
 * What agents find when they look for a source: one entry for each source, and
 * beside it what is known about the open one, or all of them as a map.
 *
 * @namespace agent.console.controller
 */
export default class DataCatalog extends Desk {
  private sources: DataSourceSummary[] = [];

  onInit(): void { this.start({groups: [], total: 0, query: '', busy: false}); this.desk('dataCatalog', 'dataSource'); }

  protected read(quiet = false): Promise<void> {
    return this.load(async current => {
      const sources = await this.service().listDataSources();
      if (current()) { this.sources = sources; this.show(); }
    }, quiet);
  }
  private show(): void {
    const q = String(this.get('/query')).trim().toLowerCase();
    const rows = this.sources.filter(s => !q || `${s.name} ${s.title} ${s.destination} ${s.used_by.join(' ')}`.toLowerCase().includes(q))
      .map(s => ({key: `${s.kind}:${s.name}`, kind: s.kind, title: s.title || s.name, enabled: s.enabled,
        detail: s.last_import ? `${many(s.nodes, 'entry').replace('entrys', 'entries')}, ${dataCatalog.completenessPercent(s.hint_completeness) ? `${dataCatalog.completenessText(s.hint_completeness)} described` : 'nothing added yet'}` : 'Not read yet'}))
      .sort((a, b) => a.title.localeCompare(b.title));
    this.set('/total', this.sources.length);
    this.set('/groups', Object.entries(KINDS).map(([kind, name]) => ({name, rows: rows.filter(r => r.kind === kind)})).filter(g => g.rows.length).map(g => ({...g, count: g.rows.length})));
  }
  onFilter(event: Event): void { this.set('/query', this.value(event)); this.show(); }
  onMore(): void {
    this.ask({title: 'Read all sources again?', message: 'Every source an enabled agent uses is taken over again as it is registered now. What you wrote here stays.', action: 'Read again', go: () => void this.rebuild()});
  }
  onMap(): void { if (this.component().app().getProperty('/desk/wide')) this.navTo('dataCatalog'); else this.navTo('dataSource', {id: MAP}); }
  private async rebuild(): Promise<void> {
    this.set('/busy', true);
    try {
      const r = await this.service().rebuildDataCatalog();
      this.done(this.text('dcRebuilt', [r.imported, r.removed, r.vectors])); await this.read(true); this.component().changed.dataSource?.();
    } catch (e) { this.report(e); } finally { this.set('/busy', false); }
  }
}
