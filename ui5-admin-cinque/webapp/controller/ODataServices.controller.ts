import SourceList, { type SourceRow } from './SourceList';

/** @namespace agent.console.controller */
export default class ODataServices extends SourceList {
  onInit(): void { this.listOf('odataServices', 'odataService'); }
  protected async rowsNow(): Promise<SourceRow[]> {
    const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
    return (await this.service().listODataServices()).map(s => ({name: s.name, title: s.title || s.name, enabled: s.enabled,
      detail: [many(s.counts.entity_sets, 'entity set'), s.counts.operations ? many(s.counts.operations, 'operation') : '', s.has_write ? 'can change data' : '', s.destination].filter(Boolean).join(', ')}));
  }
}
