import type Event from 'sap/ui/base/Event';
import Desk from './Desk';
import { NEW } from './SourcePage';

export interface SourceRow { name: string; title: string; detail: string; enabled: boolean }

/**
 * The list of one kind of data source, with the open one beside it.
 *
 * @namespace agent.console.controller
 */
export default abstract class SourceList extends Desk {
  private rows: SourceRow[] = [];
  private entry = '';

  protected abstract rowsNow(): Promise<SourceRow[]>;

  protected listOf(list: string, entry: string): void { this.entry = entry; this.start({groups: [], total: 0, query: ''}); this.desk(list, entry); }
  protected read(quiet = false): Promise<void> {
    return this.load(async current => {
      const rows = await this.rowsNow(); if (!current()) return;
      this.rows = rows.sort((a, b) => a.title.localeCompare(b.title)); this.show();
    }, quiet);
  }
  private show(): void {
    const q = String(this.get('/query')).trim().toLowerCase();
    const rows = this.rows.filter(r => !q || `${r.name} ${r.title} ${r.detail}`.toLowerCase().includes(q));
    this.set('/total', this.rows.length);
    this.set('/groups', ([['Enabled', rows.filter(r => r.enabled)], ['Disabled', rows.filter(r => !r.enabled)]] as [string, SourceRow[]][]).filter(([, r]) => r.length).map(([name, r]) => ({name, count: r.length, rows: r})));
  }
  onFilter(event: Event): void { this.set('/query', this.value(event)); this.show(); }
  onCreate(): void { this.navTo(this.entry, {id: NEW}); }
}
