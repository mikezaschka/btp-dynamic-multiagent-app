import type Event from 'sap/ui/base/Event';
import FormPage from './FormPage';
import { valuesOf } from '../model/form';
import { applyFields, editorStep, KINDS, kindOptions, lanes, newStep, stepFields, type Lane } from '../model/steps';
import { statusText, variant, when } from '../model/show';
import { collectBranches, collectSteps, type UiStep } from '../shared/model/workflowSteps';
import { emptyRule, kindOf, wireConfigFromUi } from '../shared/model/stepKinds';
import { validateWorkflowSteps } from '../shared/model/workflowStepRules';
import { AdminError } from '../shared/service/AdminService';
import type { StepKind, WorkflowBranch, WorkflowDetail, WorkflowInput } from '../shared/service/types';

const EMPTY: WorkflowInput = {name: '', description: '', api_slug: '', run_as_principal: '', run_timeout_seconds: 1800, skip_seen_items: true, max_parallel_items: 1, on_unknown_branch: 'fail', enabled: true, branches: [], steps: []};
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** @namespace agent.console.controller */
export default class Workflow extends FormPage {
  private agents: string[] = [];
  private steps: UiStep[] = [];
  private branches: WorkflowBranch[] = [];
  private editing: UiStep = newStep('agent', null);
  /** The lane a new step goes to. */
  private lane?: Lane;

  onInit(): void {
    this.start({id: 0, title: '', runnable: false, tab: 'steps', w: {}, lanes: [], runs: [], unknown: [{key: 'fail', text: 'The item fails'}, {key: 'skip', text: 'The branch is left out'}], errors: {}, step: {open: false, index: -1, kind: 'agent', kinds: kindOptions, rules: [], fields: []}, branch: {open: false}});
    this.onRoute(['workflow'], ({id}) => void this.read(id));
  }
  private read(id: string): Promise<void> {
    this.set('/tab', id === 'new' ? 'general' : 'steps'); this.set('/errors', {});
    return this.load(async current => {
      const s = this.service();
      const [w, agents, runs] = await Promise.all([id === 'new' ? Promise.resolve(copy(EMPTY) as WorkflowDetail) : s.getWorkflow(Number(id)), s.listAgents(), id === 'new' ? [] : s.listWorkflowRuns({workflowId: Number(id), limit: 20}).catch(() => [])]);
      if (!current()) return;
      this.agents = agents.map(a => a.name).sort((a, b) => a.localeCompare(b));
      this.set('/runs', runs.map(r => ({id: r.id, when: when(r.started_at), summary: r.error || r.summary || '', variant: variant(r.status), statusText: statusText(r.status)})));
      this.fill(w);
    });
  }
  private fill(w: WorkflowDetail): void {
    this.steps = w.steps.map(editorStep); this.branches = copy(w.branches);
    this.set('/id', w.id || 0); this.set('/title', w.name); this.set('/runnable', w.enabled);
    const {branches, steps, id, ...base} = w;
    const keys = Object.keys(EMPTY).filter(k => k !== 'branches' && k !== 'steps');
    this.set('/w', {...Object.fromEntries(keys.map(k => [k, (base as any)[k] ?? ''])), run_timeout_seconds: String(w.run_timeout_seconds), max_parallel_items: String(w.max_parallel_items)});
    this.show(); this.keep(this.form());
  }
  private show(): void {
    this.set('/lanes', lanes(this.steps, this.branches));
  }
  private form() { return {w: this.get('/w'), branches: collectBranches(this.branches), steps: collectSteps(this.steps)}; }
  onEdit(): void { setTimeout(() => this.compare(this.form())); }
  private changed(): void { this.show(); this.onEdit(); }

  // ---------------------------------------------------------------- steps
  onAddStep(event: Event): void {
    this.lane = this.row(event) as Lane; this.editing = newStep('agent', this.lane.branch); this.openStep(-1);
  }
  onEditStep(event: Event): void { const {index} = this.row(event); this.lane = undefined; this.editing = copy(this.steps[index]); this.openStep(index); }
  private openStep(index: number): void {
    this.set('/step', {...this.get('/step'), open: true, index, title: index === -1 ? 'Add step' : 'Edit step', error: ''});
    this.stepForm(kindOf(this.editing));
  }
  private stepForm(kind: StepKind): void {
    this.set('/step/kind', kind); this.set('/step/about', KINDS[kind].about); this.set('/step/error', '');
    this.number(this.editing.cfg?.kind === kind ? copy(this.editing.cfg.rules) : []);
    this.setFields('/step/fields', stepFields(kind, this.editing.cfg?.kind === kind ? this.editing : {...this.editing, cfg: undefined}, this.agents, !this.editing.branch_key));
  }
  private number(rules: any[]): void { this.set('/step/rules', rules.map((r, i) => ({...r, no: i + 1}))); }
  onStepKind(event: Event): void { this.stepForm(this.value(event) as StepKind); }
  onAddRule(): void { this.number([...this.get('/step/rules'), emptyRule()]); }
  onRemoveRule(event: Event): void { const i = this.index(event); this.number(this.get('/step/rules').filter((_: any, at: number) => at !== i)); }
  onStepCancel(): void { this.set('/step/open', false); }
  onStepOk(): void {
    const {kind, index, fields, rules} = this.get('/step');
    const step = applyFields(this.editing, kind, valuesOf(fields));
    if (kind === 'condition') step.cfg!.rules = rules.map(({no, ...r}: any) => r);
    if (kind === 'agent' && !step.agent_name) { this.mark('/step/fields', 'agent_name', 'Choose an agent.'); return; }
    try { wireConfigFromUi(kind, step.cfg); } catch (e) { this.set('/step/error', (e as Error).message); return; }
    const next = this.steps.slice();
    // Only one step lists the items: the newest choice counts.
    if (step.fan_out) next.forEach((s, i) => { if (i !== index && s.fan_out) next[i] = {...s, fan_out: false, max_new_items_text: ''}; });
    if (index === -1) next.splice(this.place(next), 0, step); else next[index] = step;
    this.steps = next; this.set('/step/open', false); this.changed();
  }
  /** Behind the last step of the lane; in the main line before the step that lists the items. */
  private place(steps: UiStep[]): number {
    const fan = steps.findIndex(s => !s.branch_key && s.fan_out);
    return this.lane && !this.lane.branch && !this.lane.after && fan >= 0 ? fan : steps.length;
  }
  onStepMenu(event: Event): void {
    const {index, title} = this.row(event), action = this.value(event), group = this.steps[index].branch_key || null;
    if (action === 'delete') { this.steps.splice(index, 1); this.changed(); this.done(`Step ${title} removed. Save to keep this.`); return; }
    if (action === 'copy') { this.steps.splice(index + 1, 0, {...copy(this.steps[index]), fan_out: false, max_new_items_text: ''}); this.changed(); return; }
    let to = index; const by = action === 'up' ? -1 : 1;
    do to += by; while (this.steps[to] && (this.steps[to].branch_key || null) !== group);
    if (!this.steps[to]) return;
    [this.steps[index], this.steps[to]] = [this.steps[to], this.steps[index]]; this.changed();
  }

  // ---------------------------------------------------------------- branches
  onAddBranch(): void { this.set('/branch', {open: true, old: '', key: '', description: '', error: ''}); }
  onEditBranch(event: Event): void { const b = this.branches.find(x => x.key === this.row(event).branch)!; this.set('/branch', {open: true, old: b.key, key: b.key, description: b.description, error: ''}); }
  onBranchCancel(): void { this.set('/branch/open', false); }
  onBranchOk(): void {
    const {old, key: typed, description} = this.get('/branch'), key = String(typed).trim();
    const error = !key ? 'Give the branch a key.' : key !== old && this.branches.some(b => b.key === key) ? 'There is a branch with this key.' : '';
    if (error) { this.set('/branch/error', error); return; }
    if (old) {
      this.branches = this.branches.map(b => b.key === old ? {...b, key, description} : b);
      this.steps = this.steps.map(s => s.branch_key === old ? {...s, branch_key: key} : s);
    } else this.branches = [...this.branches, {key, description, position: this.branches.length + 1}];
    this.set('/branch/open', false); this.changed();
  }
  onDeleteBranch(event: Event): void {
    const {branch, rows} = this.row(event);
    this.ask({title: `Delete branch ${branch}?`, message: rows.length ? `Its ${rows.length === 1 ? 'step goes' : `${rows.length} steps go`} with it.` : 'It has no steps.', action: 'Delete', destructive: true, go: () => {
      this.branches = this.branches.filter(b => b.key !== branch); this.steps = this.steps.filter(s => s.branch_key !== branch);
      this.changed();
    }});
  }

  // ---------------------------------------------------------------- saving
  /** Names a step as the lanes show it: "Step 3" of a flat list means nothing here. */
  private where(index: number): string {
    for (const lane of this.get('/lanes') as Lane[]) { const row = lane.rows.find(r => r.index === index); if (row) return `${lane.title}, step ${row.no} (${row.title})`; }
    return `Step ${index + 1}`;
  }
  private refuse(tab: string, text: string, errors: Record<string, string> = {}): void { this.set('/tab', tab); this.set('/error', text); this.set('/errors', errors); }
  async onSave(): Promise<void> {
    const w = this.get('/w'), id = this.get('/id'); this.set('/error', ''); this.set('/errors', {});
    if (!w.name.trim()) { this.refuse('general', 'Give the workflow a name.', {name: 'Give the workflow a name.'}); return; }
    let steps;
    try { steps = collectSteps(this.steps, true, 'New items per run must be a whole number from 1 to 500.'); }
    catch (e) { const [row, text] = (e as Error).message.split('\0'); this.refuse('steps', `${this.where(Number(row) - 1)}: ${text}`); return; }
    if (this.branches.length && !steps.some(s => s.fan_out)) { this.refuse('steps', 'Branches run for each item, so one agent step of the main line has to list the items. Edit it and switch on "Lists the items".'); return; }
    const problems = Object.entries(validateWorkflowSteps(steps));
    if (problems.length) { this.refuse('steps', problems.map(([i, text]) => Number(i) < 0 ? text : `${this.where(Number(i))}: ${text}`).join('\n')); return; }
    this.set('/saving', true);
    try {
      const saved = await this.service().upsertWorkflow({...w, run_timeout_seconds: Number(w.run_timeout_seconds), max_parallel_items: Number(w.max_parallel_items), branches: collectBranches(this.branches), steps}, id || undefined);
      this.done(`${saved.name} saved.`); this.fill(saved);
      if (!id) this.navTo('workflow', {id: saved.id}, true);
    } catch (e) {
      this.report(e);
      const key = e instanceof AdminError ? Object.keys(e.fieldErrors)[0] : undefined;
      if (key) { this.set('/errors', (e as AdminError).fieldErrors); if (key in w) this.set('/tab', 'general'); }
    } finally { this.set('/saving', false); }
  }
  onTab(event: Event): void { this.set('/tab', this.value(event)); }
  onBack(): void { this.navTo('workflows'); }
  async onRun(): Promise<void> {
    try { const {run_id} = await this.service().runWorkflowNow(this.get('/id')); this.navTo('workflowRun', {id: run_id}); } catch (e) { this.report(e); }
  }
}
