import SourcePage, { type Ask, type Said } from './SourcePage';
import inaQueries, { DESTINATION_TEXTS, type InaQueryForm } from '../shared/model/inaQueries';
import { AdminError } from '../shared/service/AdminService';
import type { InaDefinition, InaQuery as Query } from '../shared/service/inaTypes';

const TYPES: Record<string, string> = {single: 'inaVariableSingle', interval: 'inaVariableInterval', multiple: 'inaVariableMultiple'};
const some = (n: number, name: string): string => `${n} ${name}${n === 1 ? '' : 's'}`;

/** @namespace agent.console.controller */
export default class InaQuery extends SourcePage<Query, InaQueryForm> {
  onInit(): void { this.open('inaQueries', 'inaQuery', {parts: [], described: '', readAt: null}); }

  protected one(name: string): Promise<Query> { return this.service().getInaQuery(name); }
  protected empty(): InaQueryForm { return inaQueries.emptyForm(); }
  protected formOf(query: Query): InaQueryForm { return inaQueries.formOf(query); }
  protected problems(form: InaQueryForm) { return inaQueries.validateInput(form); }
  protected send(form: InaQueryForm, stamp: string | null, fresh: boolean): Promise<Query> {
    return fresh ? this.service().createInaQuery(inaQueries.toInput(form)) : this.service().updateInaQuery(form.name, inaQueries.toUpdate(form, stamp));
  }
  protected drop(name: string) { return this.service().deleteInaQuery(name); }
  protected said = (key: string, args?: (string | number)[]): string => this.text(DESTINATION_TEXTS[key] || key, args);
  protected question(stored: InaQueryForm, form: InaQueryForm, users: Query['used_by']): Ask | undefined {
    const texts = inaQueries.identityTexts(inaQueries.identityChange(stored, form), inaQueries.usedByNames(users));
    return texts.length ? {title: this.text('inaIdentityConfirmTitle'), message: texts.map(t => this.text(t.key, t.args)).join('\n\n')} : undefined;
  }
  /** What SAP said the query holds. It is read there, never typed here. */
  protected shown(query?: Query): void {
    const d: InaDefinition | null = query?.definition ?? null, list = (rows: any[], detail: (row: any) => string) => rows.map(r => ({title: r.label || r.name, detail: [r.label && r.label !== r.name ? r.name : '', detail(r)].filter(Boolean).join(', ')}));
    this.set('/readAt', d ? query!.metadata_fetched_at : null);
    this.set('/parts', d ? [
      {name: 'Measures', rows: list(d.measures, m => m.unit ? `in ${m.unit}` : '')}, {name: 'Dimensions', rows: list(d.dimensions, () => '')},
      {name: 'Variables', rows: list(d.variables, v => [v.mandatory ? 'needs a value' : 'optional', this.text(TYPES[v.type] || v.type).toLowerCase()].join(', '))}
    ].filter(p => p.rows.length).map(p => ({...p, count: p.rows.length})) : []);
  }

  protected async call(name: string): Promise<Said> {
    try {
      const r = await this.service().testInaQuery(name), status = r.status === null ? '–' : r.status;
      return r.ok ? {variant: 'positive', text: this.text('inaTestOk', [status, r.duration_ms, (r.columns || []).join(', ') || this.text('inaTestNoColumns')])} : {variant: 'destructive', text: this.text('inaTestFailed', [status, r.duration_ms])};
    } catch (e) {
      const said = this.besides(e); if (said) return said;
      if (e instanceof AdminError && e.code === 'variable_required') return {variant: 'information', text: this.text('inaTestNotRun', [e.detail])};
      throw e;
    }
  }
  private besides(e: unknown): Said | undefined {
    if (e instanceof AdminError && e.code === 'busy') return {variant: 'critical', text: this.text('inaBusy')};
    if (e instanceof AdminError && e.status === 404) { this.set('/stale', 'deleted'); return {variant: 'destructive', text: e.detail}; }
    return undefined;
  }
  /** Reads the query's parts in SAP. The server stores them, which gives the query a new version: it is read again. */
  async onDescribe(): Promise<void> {
    const id = this.get('/id'), again = async (said: Said | null) => { if (id !== this.get('/id')) return; await this.read(id); this.set('/test', said); };
    this.set('/busy', 'describe'); this.set('/test', null);
    try {
      const r = await this.service().describeInaQuery(id);
      this.outcome(`Read from SAP: ${some(r.dimensions, 'dimension')}, ${some(r.measures, 'measure')}, ${some(r.variables, 'variable')}`, r);
      await again(r.truncated ? {variant: 'critical', text: this.text('inaDescribeTruncated')} : null); this.component().changed.inaQueries?.();
    } catch (e) {
      if (e instanceof AdminError && e.status === 409) await again({variant: 'critical', text: this.text('inaDescribeMoved')});
      else { this.set('/test', this.besides(e) || {variant: 'destructive', text: this.message(e)}); if (e instanceof AdminError && [401, 403].includes(e.status)) this.report(e); }
    } finally { this.set('/busy', ''); }
  }
}
