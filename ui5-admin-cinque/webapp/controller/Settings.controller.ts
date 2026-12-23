import type Event from 'sap/ui/base/Event';
import Element from 'sap/ui/core/Element';
import Base from './Base';
import Beat from '../model/Beat';
import { save } from '../model/file';
import { count, when } from '../model/show';
import costMonths from '../shared/model/costMonths';
import importBundle from '../shared/model/importBundle';
import modelPrices, { type PricesForm } from '../shared/model/modelPrices';
import modelProviders, { type ProviderForm } from '../shared/model/modelProviders';
import { AdminError } from '../shared/service/AdminService';
import type { Mode } from '../Component';
import type { Look } from '../theme/looks';
import type { ModelPrices } from '../shared/service/costTypes';
import type { EmbeddingsStatus } from '../shared/service/dataCatalogTypes';
import type { ModelProvidersStatus } from '../shared/service/modelProviderTypes';
import type { ImportPayload, ReloadOutcome } from '../shared/service/types';

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const AUTO = 'auto';
/** The sections, and what each is found by. */
const SECTIONS = [
  {key: 'general', text: 'General', about: 'default model orchestrator instructions running agents reload restart application'},
  {key: 'appearance', text: 'Appearance', about: 'theme evergreen sap fiori cinque light dark system mode'},
  {key: 'models', text: 'Model providers', about: 'anthropic openai api key address models test'},
  {key: 'cost', text: 'Prices and cost', about: 'price capacity unit euro tokens month billed estimated'},
  {key: 'search', text: 'Source search', about: 'embedding embeddings vectors rank meaning data source'},
  {key: 'config', text: 'Import and export', about: 'configuration file download upload backup'}
];

type Part = 'model' | 'orchestrator' | 'prices' | 'embeddings' | `providers/${number}`;

/** The content of the settings dialog. What is changed is saved at once: a choice when it is made, a text when its field is left. @namespace agent.console.controller */
export default class Settings extends Base {
  private stored = {model: '', orchestrator: '', prices: modelPrices.fromAnswer(null) as PricesForm, embeddings: ''};
  private bundle?: ImportPayload;
  private beat?: Beat;
  private sections?: object;
  /** Saves run one after the other: each sends what is there when its turn comes. */
  private queue: Promise<void> = Promise.resolve();

  onInit(): void {
    this.start({tab: 'general', find: '', shown: {}, sections: SECTIONS, model: {name: '', options: []}, orchestrator: {text: ''}, reloading: false, providers: [], providerInfo: '', prices: {cuPrice: '', rows: []}, priceErrors: {}, removed: null, months: [], span: '6', costLine: '',
      embeddings: {facts: [], options: [], notice: '', enabled: false, model: AUTO, changed: false, running: false, effective: '', offers: [], offer: '', group: '', deploying: false}, import: {file: '', replace: false, ready: false, busy: false, summary: '', result: ''}});
  }
  /** Another section starts at its top. */
  onAfterRendering(): void {
    this.sections ??= this.model().bindProperty('/tab').attachChange(() => { const pane = this.byId('pane')?.getDomRef(); if (pane) pane.scrollTop = 0; });
  }
  /** Opened: everything is read afresh. */
  enter(tab?: string): void {
    if (SECTIONS.some(section => section.key === tab)) this.set('/tab', tab);
    this.set('/find', ''); this.onFind(); this.set('/error', ''); this.status('idle'); this.set('/loading', true);
    this.set('/import', {file: '', replace: false, ready: false, busy: false, summary: '', result: ''}); this.bundle = undefined;
    void this.read();
    this.beat ??= new Beat(() => this.get('/embeddings/running') ? this.readEmbeddings() : Promise.resolve(), 3000);
  }
  leave(): void { this.version++; this.restore(); this.beat?.stop(); this.beat = undefined; }
  onExit(): void { this.beat?.stop(); }

  private read(): Promise<void> {
    return this.load(async current => {
      await this.queue;
      const s = this.service(), missing: string[] = [];
      // One part that cannot be read must not hide the others.
      const part = <T>(what: string, call: Promise<T>) => call.catch(e => { if (e instanceof AdminError && [401, 403].includes(e.status)) throw e; missing.push(what); return null; });
      const [model, orchestrator, providers, prices, months, embeddings] = await Promise.all([part('the default model', s.getModel()), part('the orchestrator', s.getOrchestrator()), part('the model providers', s.getModelProviders()), part('the prices', s.getModelPrices()), part('the cost', s.getCostMonths(Number(this.get('/span')))), part('the source search', s.getEmbeddings())]);
      if (!current()) return;
      if (model) this.showModel(model);
      if (orchestrator) { this.stored.orchestrator = orchestrator.instructions; this.set('/orchestrator/text', orchestrator.instructions); }
      if (providers) this.showProviders(providers);
      if (prices) this.showPrices(prices);
      if (months) { this.set('/months', costMonths.rows(months, this.text)); this.set('/costLine', costMonths.serviceLine(months, this.text)?.text || ''); }
      if (embeddings) this.showEmbeddings(embeddings);
      this.touch();
      if (missing.length) setTimeout(() => this.set('/error', `Could not read ${missing.join(', ')}. The rest works.`));
    });
  }
  // ---------------------------------------------------------------- saving
  private changed(part: Part): boolean {
    switch (part) {
      case 'model': return this.get('/model/name') !== this.stored.model;
      case 'orchestrator': return this.get('/orchestrator/text') !== this.stored.orchestrator;
      case 'prices': return modelPrices.isDirty(this.get('/prices'), this.stored.prices);
      case 'embeddings': return this.embeddingKey() !== this.stored.embeddings;
      default: { const p = this.get(`/${part}`); return !!p && modelProviders.isDirty(p.form, p.was); }
    }
  }
  private parts(): Part[] { return ['model', 'orchestrator', 'prices', 'embeddings', ...(this.get('/providers') as unknown[]).map((_, i) => `providers/${i}` as Part)]; }
  /** Says to the frame whether something is not saved yet. */
  private touch(): void {
    (this.get('/providers') as unknown[]).forEach((_, i) => this.set(`/providers/${i}/changed`, this.changed(`providers/${i}`)));
    this.component().app().setProperty('/settings/dirty', this.parts().some(part => this.changed(part)));
  }
  private status(state: 'idle' | 'saving' | 'saved' | 'error'): void { this.component().app().setProperty('/settings/save', {state, time: state === 'saved' ? new Date().toISOString() : ''}); }
  onEdit(): void { setTimeout(() => this.touch()); }
  private save(part: Part): Promise<void> {
    return this.queue = this.queue.then(async () => {
      this.touch(); this.clearErrors(part);
      if (!this.changed(part)) { if (!this.component().app().getProperty('/settings/dirty') && this.component().app().getProperty('/settings/save/state') === 'error') { this.status('idle'); this.set('/error', ''); } return; }
      this.status('saving'); this.set('/error', '');
      let stored = false;
      try {
        stored = await (part === 'model' ? this.saveModel() : part === 'orchestrator' ? this.saveOrchestrator() : part === 'prices' ? this.savePrices() : part === 'embeddings' ? this.saveEmbeddings() : this.saveProvider(`/${part}`));
      } catch (e) { this.report(e); }
      this.touch(); this.status(stored ? 'saved' : 'error');
    });
  }
  private clearErrors(part: Part): void {
    if (part === 'prices') { this.set('/priceErrors', {}); (this.get('/prices/rows') as unknown[]).forEach((_, i) => this.set(`/prices/rows/${i}/errors`, {})); }
    else if (part.startsWith('providers/')) this.set(`/${part}/errors`, {});
  }
  /** What could not be saved and was given up is not sent when the settings are opened and closed again. */
  private restore(): void {
    this.set('/model/name', this.stored.model); this.set('/orchestrator/text', this.stored.orchestrator); this.set('/prices', copy(this.stored.prices)); this.set('/priceErrors', {});
    const [enabled, model] = this.stored.embeddings.split(' '); this.set('/embeddings/enabled', enabled === 'true'); this.set('/embeddings/model', model || AUTO);
    (this.get('/providers') as any[]).forEach((p, i) => this.set(`/providers/${i}`, {...p, form: copy(p.was), errors: {}}));
    if (!this.stored.embeddings) this.stored.embeddings = this.embeddingKey();
    this.touch();
  }
  /** Saves what is still open: a field that was not left when the settings are closed. */
  async flush(): Promise<void> { await Promise.all(this.parts().map(part => this.save(part))); }
  /** Success stands in the header; only a save that is not active yet needs a word of its own. */
  private live(what: string, answer: ReloadOutcome): void { if (answer.reload_failed) this.outcome(what, answer); }
  // The binding takes the value over after the event.
  private saveSoon(part: Part): void { setTimeout(() => void this.save(part)); }
  onModel(): void { this.saveSoon('model'); }
  onOrchestrator(): void { this.saveSoon('orchestrator'); }
  onPrice(): void { this.saveSoon('prices'); }
  onEmbeddings(): void { this.saveSoon('embeddings'); }
  onProvider(event: Event): void { this.saveSoon(this.path(event).slice(1) as Part); }
  private async act(work: () => Promise<void>): Promise<void> { this.set('/error', ''); try { await work(); } catch (e) { this.report(e); } this.touch(); }

  // ---------------------------------------------------------------- general
  private showModel(m: {model_name: string; available: string[]; default: string}): void {
    this.stored.model = m.model_name || m.default;
    this.set('/model', {...this.get('/model'), name: this.stored.model, options: [...new Set([...m.available, this.stored.model])].filter(Boolean).map(k => ({key: k, text: k}))});
  }
  private async saveModel(): Promise<boolean> { const m = await this.service().setModel(this.get('/model/name')); this.stored.model = m.model_name || m.default; return true; }
  private async saveOrchestrator(): Promise<boolean> {
    const text = this.get('/orchestrator/text'), saved = await this.service().setOrchestrator(text);
    this.stored.orchestrator = text; this.live('Instructions saved', saved); return true;
  }
  onReload(): void {
    this.set('/reloading', true);
    void this.act(async () => { const r = await this.service().reload(); this.done(`Reloaded: ${r.enabled} of ${r.agents} agents are enabled.`); }).finally(() => this.set('/reloading', false));
  }
  onRestart(): void {
    this.ask({title: 'Restart the application?', message: 'Runs and answers in progress stop. It takes about a minute until everybody can go on.', action: 'Restart', destructive: true, go: () => void this.act(async () => { await this.service().restart(); this.done('The restart was requested.'); })});
  }

  // ---------------------------------------------------------------- providers
  private showProviders(status: ModelProvidersStatus): void {
    this.set('/providerInfo', modelProviders.infoTexts(status).map(t => this.text(t.key, t.args)).join('\n'));
    const before = this.get('/providers') as any[];
    this.set('/providers', modelProviders.PROVIDERS.map((name, i) => {
      const form = modelProviders.toForm(modelProviders.providerOf(status, name));
      return {name, title: this.text(modelProviders.titleKey(name)), form, was: copy(form), errors: {}, test: '', changed: false, open: before[i]?.open === true, ...this.aboutProvider(status, i)};
    }));
  }
  /** What the server says about a provider, apart from what can be typed. */
  private aboutProvider(status: ModelProvidersStatus, i: number): object {
    const p = modelProviders.providerOf(status, modelProviders.PROVIDERS[i]), say = (t: {key: string; args?: string[]}) => this.text(t.key, t.args), models = p?.effective_models?.length || 0;
    return {stored: p?.has_stored_key === true, summary: !p?.enabled ? 'Off' : !p.has_key ? 'On, but without an API key' : models === 1 ? '1 model on offer' : models ? `${models} models on offer` : 'On, no models yet',
      keyHint: `${say(modelProviders.keyPlaceholder(p))}. In effect: ${say(modelProviders.keySource(p).text)}.`, offered: `Separated by commas. On offer now: ${say(modelProviders.effectiveText(p))}.`};
  }
  private async saveProvider(at: string, body?: ReturnType<typeof modelProviders.fromForm>): Promise<boolean> {
    const sent = copy(this.get(`${at}/form`)) as ProviderForm, title = this.get(`${at}/title`);
    this.set(`${at}/test`, '');
    try {
      const saved = await this.service().saveModelProvider(this.get(`${at}/name`), body || modelProviders.fromForm(sent));
      // What was typed while it was saved stays, for the next save. The key is not kept here.
      if (!body) { this.set(`${at}/was`, {...sent, apiKey: ''}); if (this.get(`${at}/form/apiKey`) === sent.apiKey) this.set(`${at}/form/apiKey`, ''); }
      (this.get('/providers') as any[]).forEach((p, i) => this.set(`/providers/${i}`, {...p, ...this.aboutProvider(saved, i)}));
      this.live(`${title} saved`, saved); return true;
    } catch (e) {
      const field = e instanceof AdminError ? modelProviders.refusedField(e.detail) : '';
      if (!field) throw e;
      this.set(`${at}/errors/${field}`, (e as AdminError).detail); this.set(`${at}/open`, true); return false;
    }
  }
  /** Switched on without a key it offers nothing yet: its details open, where the key is typed. */
  onOffer(event: Event): void {
    const at = this.path(event); this.onProvider(event);
    setTimeout(() => { if (this.get(`${at}/form/enabled`) && !this.get(`${at}/stored`)) this.set(`${at}/open`, true); });
  }
  onRemoveKey(event: Event): void {
    const at = this.path(event), {was, title} = this.row(event);
    this.ask({title: `Remove the key of ${title}?`, message: 'Its models stop working unless the deployment brings a key of its own.', action: 'Remove', destructive: true, go: () => void this.act(async () => { if (await this.saveProvider(at, modelProviders.removeKeyBody(was))) this.done('Key removed.'); })});
  }
  onTestProvider(event: Event): void {
    const at = this.path(event), {name} = this.row(event); this.set(`${at}/test`, 'Testing…');
    void this.act(async () => { try { const {text} = modelProviders.testOutcome(await this.service().testModelProvider(name)); this.set(`${at}/test`, this.text(text.key, text.args)); } catch (e) { this.set(`${at}/test`, ''); throw e; } });
  }

  // ---------------------------------------------------------------- prices
  private showPrices(answer: ModelPrices): void {
    this.stored.prices = modelPrices.fromAnswer(answer); this.set('/priceErrors', {}); this.set('/removed', null); this.set('/prices', copy(this.stored.prices));
  }
  /** A new row is saved once it is complete. */
  onAddPrice(): void { this.set('/prices/rows', [...this.get('/prices/rows'), modelPrices.newRow()]); this.touch(); }
  onRemovePrice(event: Event): void {
    const i = this.index(event), row = this.row(event), rows = this.get('/prices/rows') as unknown[];
    this.set('/prices/rows', rows.filter((_, at) => at !== i)); void this.save('prices');
    // Beside the list and not in a toast: what stands outside an open modal dialog cannot be pressed.
    this.set('/removed', row.input && row.output ? {row, at: i, text: `Undo removing ${row.model || 'the model'}`} : null);
  }
  onUndoPrice(): void {
    const {row, at} = this.get('/removed'), rows = [...this.get('/prices/rows')]; rows.splice(at, 0, row);
    this.set('/prices/rows', rows); this.set('/removed', null); void this.save('prices');
  }
  private async savePrices(): Promise<boolean> {
    const form = copy(this.get('/prices')) as PricesForm, sent = modelPrices.sentRows(form);
    const mark = (row: number | null, field: string, text: string) => this.set(row === null ? '/priceErrors/cuPrice' : `/prices/rows/${row}/errors/${field}`, text);
    // A row that was never stored and is not complete waits; a stored one with a gap would be deleted by a save.
    const known = new Set(modelPrices.toPayload(this.stored.prices).prices.map(p => p.model));
    const problems = modelPrices.validate(form).filter(p => p.row === null || sent.includes(p.row) || known.has(form.rows[p.row].model));
    problems.forEach(p => mark(p.row, p.field, this.text(p.text.key, p.text.args)));
    if (problems.length) return false;
    try {
      const saved = await this.service().setModelPrices(modelPrices.toPayload(form));
      this.stored.prices = {...form, stamp: saved.updated_at}; this.set('/prices/stamp', saved.updated_at);
    } catch (e) { const at = e instanceof AdminError ? modelPrices.refusedAt(e.detail, sent) : null; if (!at) throw e; mark(at.row, at.field, (e as AdminError).detail); return false; }
    await this.readMonths();
    return true;
  }
  private async readMonths(): Promise<void> {
    try { const months = await this.service().getCostMonths(Number(this.get('/span'))); this.set('/months', costMonths.rows(months, this.text)); } catch { /* The old figures stay until the page is read again. */ }
  }
  onSpan(event: Event): void { this.set('/span', this.value(event)); void this.readMonths(); }

  // ---------------------------------------------------------------- source search
  private embeddingKey(): string { return `${!!this.get('/embeddings/enabled')} ${this.get('/embeddings/model')}`; }
  private showEmbeddings(s: EmbeddingsStatus, keepForm = false): void {
    const now = this.get('/embeddings'), model = s.setting.model || AUTO, last = s.last_run;
    const deployed = s.deployed.map(d => ({key: d.model, text: `${d.model} (${d.status.toLowerCase()})`}));
    const options = [{key: AUTO, text: 'Automatic'}, ...deployed.filter((d, i) => deployed.findIndex(x => x.key === d.key) === i)];
    if (!options.some(o => o.key === model)) options.push({key: model, text: `${model} (not deployed)`});
    const offers = s.aicore_error ? [] : (s.available || []).map(a => ({key: a.model, text: a.model}));
    this.set('/embeddings', {offers, offer: offers.some(o => o.key === now.offer) ? now.offer : offers[0]?.key || '', group: s.resource_group, deploying: now.deploying, enabled: keepForm ? now.enabled : s.setting.enabled, model: keepForm ? now.model : model, options, changed: false, running: s.running, effective: s.effective_model || '',
      facts: [{label: 'Model in effect', value: s.effective_model || 'None, ranked by words'}, {label: 'Vectors', value: `${count(s.vectors)} of ${count(s.nodes)}${s.stale ? `, ${count(s.stale)} to compute` : ''}`},
        ...(s.running ? [{label: 'Computing', value: s.progress ? `${count(s.progress.done)} of ${count(s.progress.total)}` : 'Started'}] : last ? [{label: 'Last run', value: last.error_class ? `Failed (${last.error_class})` : `${count(last.embedded)} computed, ${when(last.finished_at)}`}] : [])],
      notice: s.aicore_error ? 'SAP AI Core could not be read, so the deployed models are not known.' : s.deployed.length ? '' : 'No embedding model is deployed yet.'});
    this.stored.embeddings = `${s.setting.enabled} ${model}`;
  }
  private async readEmbeddings(): Promise<void> { try { this.showEmbeddings(await this.service().getEmbeddings(), true); this.touch(); } catch { /* The next beat reads it again. */ } }
  private async saveEmbeddings(): Promise<boolean> {
    const {enabled, model} = this.get('/embeddings'); this.showEmbeddings(await this.service().setEmbeddings({enabled: !!enabled, model: model === AUTO ? null : model}), true); return true;
  }
  /** A deployment costs money for as long as it runs: it is asked about with the name and the place. */
  onDeploy(): void {
    const {offer, group} = this.get('/embeddings'); if (!offer) return;
    this.ask({title: `Deploy ${offer}?`, message: this.text(group ? 'embDeployConfirm' : 'embDeployConfirmNoGroup', group ? [offer, group] : [offer]), action: 'Deploy', go: () => void this.deploy(offer)});
  }
  private async deploy(model: string): Promise<void> {
    this.set('/embeddings/deploying', true);
    await this.act(async () => { const r = await this.service().deployEmbeddingModel(model); this.done(this.text(r.created === false ? 'embDeployExisting' : 'embDeployRequested', [model, r.status])); });
    this.set('/embeddings/deploying', false); await this.readEmbeddings();
  }
  onRunEmbeddings(): void { void this.act(async () => { await this.service().runEmbeddings(); this.set('/embeddings/running', true); await this.readEmbeddings(); }); }

  // ---------------------------------------------------------------- import and export
  onExport(): void {
    void this.act(async () => {
      save(`agents-${new Date().toISOString().slice(0, 10)}.json`, await this.service().exportConfig());
    });
  }
  async onFile(event: Event): Promise<void> {
    const file = ((event.getSource() as any).getDomRef()?.files as File[] | undefined)?.[0];
    this.bundle = undefined; this.set('/import', {...this.get('/import'), ready: false, summary: '', result: ''});
    if (!file) return;
    try {
      const b = JSON.parse(await file.text()); if (!b || typeof b !== 'object' || Array.isArray(b)) throw new Error();
      this.bundle = b;
      const parts = ([['agents', 'agents'], ['skills', 'skills'], ['workflows', 'workflows'], ['odata_services', 'OData services'], ['ina_queries', 'analytical queries']] as const).filter(([k]) => Array.isArray(b[k]) && b[k].length).map(([k, name]) => `${b[k].length} ${b[k].length === 1 ? name.replace(/ies$/, 'y').replace(/s$/, '') : name}`);
      this.set('/import/summary', parts.length ? `In this file: ${parts.join(', ')}.` : 'This file holds nothing to import.'); this.set('/import/ready', parts.length > 0 || typeof b.orchestrator_instructions === 'string');
    } catch { this.set('/import/summary', 'This is not a configuration file.'); }
  }
  async onImport(): Promise<void> {
    const bundle = this.bundle, replace = this.get('/import/replace') === true; if (!bundle) return;
    const found = importBundle.opens(bundle, await this.service().listAgents().catch(() => undefined));
    const lines = ['What has the same name is replaced.', replace ? 'What is not in the file is deleted.' : ''];
    if (!found) lines.push('What it lets agents do could not be read from the file.');
    else {
      if (found.services.length) lines.push(`OData services: ${found.services.map(s => `${s.title} (${s.userContext ? 'signed-in user' : 'technical user'}${s.writes.length ? `, writes: ${s.writes.join(', ')}` : ''})`).join('; ')}.`);
      if (found.writers.length) lines.push(`Agents that may change data: ${found.writers.map(w => `${w.agent} (${w.services.join(', ')})`).join('; ')}.`);
      if (found.approvals.length) lines.push(`Agents that newly approve pull requests: ${found.approvals.map(a => a.agent).join(', ')}.`);
    }
    this.ask({title: 'Import this configuration?', message: lines.filter(Boolean).join('\n\n'), action: 'Import', destructive: replace, go: () => void this.act(async () => {
      this.set('/import/busy', true);
      try {
        const r = await this.service().importConfig({...bundle, agents: bundle.agents || [], skills: bundle.skills || [], replace});
        this.outcome('Configuration imported', r);
        const n = (what: string, value?: number) => value ? `${value} ${value === 1 ? what.replace(/s$/, '') : what}` : '';
        const removed = [n('agents', r.removed), n('skills', r.removed_skills), n('workflows', r.removed_workflows), n('OData services', r.removed_odata_services)].filter(Boolean).join(', ');
        this.set('/import/result', [`Imported: ${[n('agents', r.imported), n('skills', r.imported_skills), n('workflows', r.imported_workflows), n('OData services', r.imported_odata_services)].filter(Boolean).join(', ') || 'nothing new'}.`, removed && `Deleted: ${removed}.`, ...(r.warnings || [])].filter(Boolean).join('\n'));
      } finally { this.set('/import/busy', false); }
    }).then(() => this.get('/error') ? undefined : this.read())});
  }

  // ---------------------------------------------------------------- sections
  /** Leaves the sections whose name or content has the words. */
  onFind(event?: Event): void {
    const words = String(event ? (event.getSource() as any).getValue() : '').toLowerCase().split(/\s+/).filter(Boolean);
    const found = SECTIONS.filter(section => words.every(word => `${section.text} ${section.about}`.toLowerCase().includes(word)));
    this.set('/shown', {...Object.fromEntries(found.map(section => [section.key, true])), none: !found.length});
    if (words.length && found.length && !found.some(section => section.key === this.get('/tab'))) this.set('/tab', found[0].key);
  }
  onLook(event: Event): void { this.component().setLook(this.value(event) as Look); }
  onMode(event: Event): void { this.component().applyMode(this.value(event) as Mode); }
  onEditor(): void { this.openEditor('#/settings'); }
}
