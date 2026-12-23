import SourceList, { type SourceRow } from './SourceList';
import { FILE, NEW } from './SourcePage';
import { pick } from '../model/file';
import odataCatalog from '../shared/model/odataCatalog';

/** @namespace agent.console.controller */
export default class ODataServices extends SourceList {
  onInit(): void { this.listOf('odataServices', 'odataService'); }
  /** The file is put on the page of a new service: what it opens is asked about there, as for every service. */
  onFile(): void {
    pick(async file => {
      if (file.size > 2_000_000) return this.set('/error', this.text('odataConfigTooLarge'));
      let read: any; try { read = JSON.parse(await file.text()); } catch { return this.set('/error', this.text('odataConfigNotJson')); }
      if (!read || typeof read !== 'object' || Array.isArray(read)) return this.set('/error', this.text('odataConfigNotObject'));
      const empty = odataCatalog.emptyService() as unknown as Record<string, unknown>, form: Record<string, unknown> = {...empty};
      for (const [key, value] of Object.entries(empty)) if (typeof read[key] === typeof value && (typeof value !== 'object' || read[key])) form[key] = read[key];
      // What the file does not say is not guessed: such a service is off, and a definition has its two lists.
      form.enabled = read.enabled === true; if (!Array.isArray(read.definition?.entity_sets) || !Array.isArray(read.definition?.operations)) return this.set('/error', this.text('odataConfigInvalid', ['definition']));
      if (!['v2', 'v4'].includes(read.odata_version)) return this.set('/error', this.text('odataConfigInvalid', ['odata_version']));
      this.set('/error', ''); this.component().draft = form; this.navTo('odataService', {id: NEW, '?query': {from: FILE}});
    });
  }
  protected async rowsNow(): Promise<SourceRow[]> {
    const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
    return (await this.service().listODataServices()).map(s => ({name: s.name, title: s.title || s.name, enabled: s.enabled,
      detail: [many(s.counts.entity_sets, 'entity set'), s.counts.operations ? many(s.counts.operations, 'operation') : '', s.has_write ? 'can change data' : '', s.destination].filter(Boolean).join(', ')}));
  }
}
