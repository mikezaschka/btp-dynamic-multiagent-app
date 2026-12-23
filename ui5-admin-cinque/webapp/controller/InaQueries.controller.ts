import SourceList, { type SourceRow } from './SourceList';

/** @namespace agent.console.controller */
export default class InaQueries extends SourceList {
  onInit(): void { this.listOf('inaQueries', 'inaQuery'); }
  protected async rowsNow(): Promise<SourceRow[]> {
    return (await this.service().listInaQueries()).map(q => ({name: q.name, title: q.title || q.name, enabled: q.enabled, detail: q.described ? `${q.query}, ${q.destination}` : `Not described yet, ${q.destination}`}));
  }
}
