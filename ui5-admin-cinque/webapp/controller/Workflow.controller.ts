import type Event from 'sap/ui/base/Event';
import { UndoHistory } from '@cinque/ui/dist/undo-history';
import FormPage from './FormPage';
import { valuesOf } from '../model/form';
import { applyFields, kindOptions, KINDS, newStep, stepFields } from '../model/steps';
import { copy, draw, EACH, graphOf, isFan, newBranch, parts, placeOf, problems, put, receives, shift, shiftBranch, spotOf, spots, stateOf, titleOf, twin, uid, wireBranches, wireSteps, without, type Graph, type GraphStep, type Problem, type Spot } from '../model/workflowGraph';
import { emptyRule, kindOf } from '../shared/model/stepKinds';
import { AdminError } from '../shared/service/AdminService';
import type { StepKind, WorkflowDetail } from '../shared/service/types';

const EMPTY: Record<string, any> = {name: '', description: '', api_slug: '', run_as_principal: '', run_timeout_seconds: 1800, skip_seen_items: true, max_parallel_items: 1, on_unknown_branch: 'fail', enabled: true};
/** Settings that say how the items are run: they are shown at the frame around them. */
const OF_ITEMS = ['skip_seen_items', 'max_parallel_items', 'on_unknown_branch'];
const NO_PANEL = {type: 'general', key: '', heading: 'Workflow', place: '', receives: '', kind: 'agent', about: '', kinds: kindOptions, canChangeKind: true, agent: '', agentId: 0, spot: '', spots: [], rules: [], fields: [], wrong: '', branchKey: '', branchText: '', branchError: ''};
const PICKS: [string, StepKind[]][] = [['Logic', ['condition', 'transform', 'http', 'python']], ['People', ['approval', 'input']]];

/**
 * A workflow as a picture that is built in place. The flow asks for every
 * change, `graph` is what is edited, and the picture is drawn from it.
 *
 * @namespace agent.console.controller
 */
export default class Workflow extends FormPage {
  private graph: Graph = {w: {}, steps: [], branches: []};
  private agents: string[] = [];
  private ids = new Map<string, number>();
  private wrong: Problem[] = [];
  private past = new UndoHistory<Graph>(this.graph);
  private typing?: ReturnType<typeof setTimeout>;
  private clip?: GraphStep;

  onInit(): void {
    this.start({id: 0, title: '', enabled: false, fresh: false, ready: false, view: 'edit', w: {...EMPTY}, nodes: [], links: [], groups: [], at: {from: '', to: '', group: ''}, moved: '', picking: false, picks: [], canUndo: false, canRedo: false,
      left: 0, open: false, panel: {...NO_PANEL}, errors: {}, unknown: [{key: 'fail', text: 'The item fails'}, {key: 'skip', text: 'The branch is left out'}]});
    this.onRoute(['workflow'], ({id}) => void this.read(id));
  }
  private flow(): any { return this.byId('flow')?.getDomRef(); }
  private roomy(): boolean { return window.innerWidth >= 1200; }

  private read(id: string): Promise<void> {
    const fresh = id === 'new';
    clearTimeout(this.typing); this.set('/fresh', fresh); this.set('/ready', false); this.set('/id', 0); this.set('/title', ''); this.set('/view', 'edit'); this.set('/errors', {}); this.set('/open', false);
    return this.load(async current => {
      const s = this.service();
      const [w, agents] = await Promise.all([fresh ? {...EMPTY, id: 0, branches: [], steps: []} as unknown as WorkflowDetail : s.getWorkflow(Number(id)), s.listAgents()]);
      if (!current()) return;
      this.ids = new Map(agents.map(a => [a.name, a.id])); this.agents = agents.filter(a => a.enabled).map(a => a.name).sort((a, b) => a.localeCompare(b));
      this.fill(w); this.set('/ready', true); this.set('/open', fresh || this.roomy());
      setTimeout(() => { if (current()) this.flow()?.fit?.(); }, 60);
    });
  }
  private fill(w: WorkflowDetail, selected = ''): void {
    const settings = Object.fromEntries(Object.keys(EMPTY).map(k => [k, (w as any)[k] ?? '']));
    settings.run_timeout_seconds = String(w.run_timeout_seconds); settings.max_parallel_items = String(w.max_parallel_items);
    this.graph = graphOf(w, settings); this.past.reset(this.graph);
    this.set('/id', w.id || 0); this.set('/title', w.name); this.set('/enabled', w.enabled); this.set('/w', settings);
    this.redraw(selected); this.choose(selected); this.keep(stateOf(this.graph));
  }
  /** The newest run is shown as a picture of its own; the others are listed there. */
  private async readRuns(go = false): Promise<void> {
    const id = this.get('/id');
    try {
      const [newest] = await this.service().listWorkflowRuns({workflowId: id, limit: 1});
      if (id !== this.get('/id')) return;
      if (go && newest) { this.set('/view', 'edit'); this.navTo('workflowRun', {id: newest.id}); }
    } catch (e) { if (go && id === this.get('/id')) this.report(e); }
  }

  // ---------------------------------------------------------------- the picture
  private selected(): string { return this.get('/panel/key'); }
  private redraw(selected = this.selected()): void {
    this.wrong = problems(this.graph, this.agents);
    const {nodes, links, groups} = draw(this.graph, this.wrong, selected);
    this.set('/nodes', nodes); this.set('/links', links); this.set('/groups', groups); this.tell();
  }
  /** Writes what a typed change does to the blocks, which stay the ones they are. */
  private freshen(): void {
    this.wrong = problems(this.graph, this.agents);
    // What was named when it was not saved goes once it is right.
    if (this.get('/panel/wrong')) this.set('/panel/wrong', this.wrong.find(x => x.key === this.selected())?.text || '');
    const now = draw(this.graph, this.wrong, this.selected());
    for (const list of ['nodes', 'groups'] as const) now[list].forEach((row, i) => { for (const [key, value] of Object.entries(row)) if (this.get(`/${list}/${i}/${key}`) !== value) this.set(`/${list}/${i}/${key}`, value); });
    this.tell();
  }
  private tell(): void {
    this.set('/left', this.wrong.filter(x => x.level === 'error').length); this.set('/canUndo', this.past.canUndo); this.set('/canRedo', this.past.canRedo);
    this.compare(stateOf(this.graph));
  }
  /** A change of what stands where: drawn again, and one step back for undo. */
  private change(graph: Graph, selected = this.selected()): void {
    this.settleTyping(); this.graph = graph; this.past.record(graph); this.redraw(selected); this.choose(selected);
  }
  /** What is typed becomes one step back when the typing rests. */
  private typed(): void {
    this.freshen(); clearTimeout(this.typing); this.typing = setTimeout(() => this.settleTyping(), 700);
  }
  private settleTyping(): void { clearTimeout(this.typing); this.typing = undefined; this.past.record(this.graph); this.set('/canUndo', this.past.canUndo); this.set('/canRedo', this.past.canRedo); }

  onSelect(): void {
    const rows = [...this.get('/nodes'), ...this.get('/groups')].filter((r: any) => r.selected), key = rows.length === 1 ? rows[0].key : '';
    this.choose(key); this.set('/open', !!key || this.roomy());
  }
  /** Shows the settings of a step, a branch or the items; of the workflow for everything else. */
  private choose(key: string): void {
    const g = this.graph, step = g.steps.find(s => s.uid === key), branch = g.branches.find(b => b.uid === key);
    if (step) {
      const fan = parts(g).fan;
      this.set('/panel', {...NO_PANEL, type: 'step', key, canChangeKind: !isFan(step), spot: spotOf(g, step), spots: isFan(step) ? [] : spots(g)}); this.words(step);
      this.kindForm(step, kindOf(step.step), !step.lane && (!fan || fan === step));
    } else if (branch) this.set('/panel', {...NO_PANEL, type: 'branch', key, heading: `Branch ${branch.key}`, place: 'An item runs through it when the agent that lists the items names its key.', branchKey: branch.key, branchText: branch.description});
    else if (key === EACH) this.set('/panel', {...NO_PANEL, type: 'items', key, heading: 'For each item', place: 'How the items of a run are worked on.'});
    else this.set('/panel', {...NO_PANEL});
  }
  private words(step: GraphStep): void {
    this.set('/panel/heading', titleOf(step)); this.set('/panel/place', placeOf(this.graph, step.uid)); this.set('/panel/receives', receives(this.graph, step.uid));
    const name = kindOf(step.step) === 'agent' ? step.step.agent_name : ''; this.set('/panel/agent', name); this.set('/panel/agentId', this.ids.get(name) || 0);
  }
  private kindForm(step: GraphStep, kind: StepKind, canList: boolean): void {
    this.set('/panel/kind', kind); this.set('/panel/about', KINDS[kind].about); this.number(copy(step.step.cfg?.rules || []));
    this.setFields('/panel/fields', stepFields(kind, step.step, this.agents, canList, step.lane ? 'branch' : spotOf(this.graph, step) as 'once' | 'after'));
  }
  private number(rules: any[]): void { this.set('/panel/rules', rules.map((r, i) => ({...r, no: i + 1}))); }

  // ---------------------------------------------------------------- typing
  /** Puts the panel into the step it shows. */
  private write(): void {
    const {key, kind, fields, rules} = this.get('/panel');
    const steps = this.graph.steps.map(s => {
      if (s.uid !== key) return s;
      const step = applyFields(s.step, kind, valuesOf(fields));
      if (kind === 'condition') step.cfg!.rules = rules.map(({no, ...r}: any) => r);
      return {...s, step};
    });
    this.graph = {...this.graph, steps}; const step = steps.find(s => s.uid === key); if (step) this.words(step);
  }
  protected fieldChanged(at: string): void {
    const {key} = this.get(at), lists = !!parts(this.graph).fan;
    if (key !== 'fan_out') { this.write(); this.typed(); return; }
    const on = this.get(`${at}/value`);
    if (on === lists) return;
    const {branches} = this.graph;
    const go = () => { this.write(); this.change(on ? this.graph : without(this.graph, branches.map(b => b.uid))); };
    if (on || !branches.length) { go(); return; }
    this.ask({title: 'Remove the branches?', message: `Branches run for each item. Without a list of items ${branches.length === 1 ? 'the branch goes' : `${branches.length} branches go`}, with the steps in ${branches.length === 1 ? 'it' : 'them'}.`, action: 'Remove', destructive: true, go, stay: () => this.choose(this.selected())});
  }
  onKind(event: Event): void {
    const kind = this.value(event) as StepKind, key = this.selected();
    this.change({...this.graph, steps: this.graph.steps.map(s => s.uid === key ? {...s, step: {...newStep(kind, null), step_timeout_seconds: s.step.step_timeout_seconds}} : s)});
  }
  onRule(): void { setTimeout(() => { this.write(); this.typed(); }); }
  onAddRule(): void { this.number([...this.get('/panel/rules'), emptyRule()]); this.onRule(); }
  onRemoveRule(event: Event): void { const i = this.index(event); this.number(this.get('/panel/rules').filter((_: any, at: number) => at !== i)); this.onRule(); }
  onEdit(): void { setTimeout(() => { this.graph = {...this.graph, w: {...this.get('/w')}}; this.typed(); }); }
  onBranchEdit(): void {
    setTimeout(() => {
      const {key: at, branchKey: key, branchText: description} = this.get('/panel');
      this.graph = {...this.graph, branches: this.graph.branches.map(b => b.uid === at ? {...b, key, description} : b)};
      this.set('/panel/heading', `Branch ${key}`); this.typed(); this.set('/panel/branchError', this.wrong.find(x => x.key === at && !x.text.startsWith('Add'))?.text || '');
    });
  }

  // ---------------------------------------------------------------- building
  /** A plus was pressed: what can stand there. */
  onPlace(): void {
    const p = parts(this.graph), {group, from} = this.get('/at') as Spot;
    const once = !this.graph.branches.some(b => b.uid === group) && group !== EACH && group !== 'every' && from !== p.fan?.uid;
    const kinds = (list: StepKind[]) => list.map(k => ({key: k, text: KINDS[k].text, icon: KINDS[k].icon, description: KINDS[k].about}));
    this.set('/picks', [
      {label: 'Agents', items: this.agents.map(a => ({key: `agent:${a}`, text: a, icon: KINDS.agent.icon, description: ''}))},
      ...PICKS.map(([label, list]) => ({label, items: [...kinds(list), ...(label === 'Logic' && once && !p.fan ? [{key: 'items', text: 'For each item', icon: 'repeat', description: 'An agent lists items, and the steps after it run for each.'}] : [])]}))
    ].filter(x => x.items.length));
  }
  onPick(event: Event): void {
    const value = this.value(event); if (!value) return;
    const [kind, name] = value.startsWith('agent:') ? ['agent', value.slice(6)] : [value === 'items' ? 'agent' : value, ''];
    this.set('/picking', false);
    this.add({uid: uid(), lane: '', step: {...newStep(kind as StepKind, null), agent_name: name, fan_out: value === 'items'}}, this.get('/at'));
  }
  private add(step: GraphStep, at: Spot): void {
    this.change(put(this.graph, step, at), step.uid); this.set('/open', true);
    this.show(step.uid); setTimeout(() => this.focusField(step.step.agent_name ? 1 : 0), 250);
  }
  private show(key: string): void { setTimeout(() => this.flow()?.reveal?.(key, true), 100); }
  /** Goes to a field of what was added, unless somebody is in the panel already. */
  private focusField(n = 0): void {
    if (this.byId('panel')?.getDomRef()?.contains(document.activeElement)) return;
    const fields = this.byId('stepFields')?.getDomRef()?.querySelectorAll<HTMLElement>('cq-input, cq-textarea, cq-editor, cq-select, cq-number-input'); fields?.[n]?.focus?.({preventScroll: true});
  }
  onMove(): void {
    const step = this.graph.steps.find(s => s.uid === this.get('/moved')); if (step) this.change(put(this.graph, step, this.get('/at')), step.uid);
  }
  onRemove(): void {
    const keys = [...this.get('/nodes'), ...this.get('/groups')].filter((r: any) => r.selected && (r.isStep || r.isBranch)).map((r: any) => r.key);
    if (keys.length) this.remove(keys);
  }
  /** Undo brings it back, so nothing is asked; the last thing that lists items takes the branches along and asks. */
  private remove(keys: string[]): void {
    const {fan, lanes} = parts(this.graph), all = fan && keys.includes(fan.uid) ? [...keys, ...lanes.map(l => l.branch.uid)] : keys, go = () => this.change(without(this.graph, all), '');
    if (all.length === keys.length || !lanes.length) { go(); return; }
    this.ask({title: 'Remove the branches too?', message: 'This agent lists the items the branches run for. The branches and their steps go with it.', action: 'Remove', destructive: true, go});
  }
  onStepMenu(event: Event): void {
    const {key} = this.row(event), action = this.value(event), step = this.graph.steps.find(s => s.uid === key); if (!step) return;
    if (action === 'delete') this.remove([key]);
    else if (action === 'copy') { const two = twin(step), next = this.graph.steps.slice(); next.splice(next.indexOf(step) + 1, 0, two); this.change({...this.graph, steps: next}, two.uid); this.set('/open', true); this.show(two.uid); }
    else this.change(shift(this.graph, key, action === 'up' ? -1 : 1), key);
  }
  onAddBranch(): void {
    const branch = newBranch(this.graph); this.change({...this.graph, branches: [...this.graph.branches, branch]}, branch.uid);
    this.set('/open', true); this.show(branch.uid);
    setTimeout(() => { const field = this.byId('branchKey')?.getDomRef() as any; field?.focus?.({preventScroll: true}); field?.select?.(); }, 250);
  }
  onBranchMenu(event: Event): void {
    const {key} = this.row(event), action = this.value(event);
    if (action === 'delete') this.remove([key]); else this.change(shiftBranch(this.graph, key, action === 'left' ? -1 : 1), key);
  }
  /** Takes the step to the end of another line, for whom does not drag it. */
  onSpot(event: Event): void {
    const step = this.graph.steps.find(s => s.uid === this.selected()), spot = this.value(event); if (!step || spot === spotOf(this.graph, step)) return;
    const {once, fan, after} = parts(this.graph), rest = after.filter(s => s !== step);
    this.change(put(this.graph, step, spot === 'once' ? {from: '', to: fan?.uid || '', group: ''} : spot === 'after' ? {from: (rest.at(-1) || once.at(-1))?.uid || '', to: '', group: EACH} : {from: '', to: '', group: spot}), step.uid); this.show(step.uid);
  }
  onOpenAgent(): void { this.navTo('agent', {id: this.get('/panel/agentId')}); }
  onUndo(): void { this.settleTyping(); this.back(this.past.undo()); }
  onRedo(): void { this.back(this.past.redo()); }
  private back(graph: Graph): void {
    const key = this.selected(), there = key === EACH || graph.steps.some(s => s.uid === key) || graph.branches.some(b => b.uid === key);
    this.graph = graph; this.set('/w', {...graph.w}); this.redraw(there ? key : ''); this.choose(there ? key : '');
  }
  onCopy(): void { const step = this.graph.steps.find(s => s.uid === this.selected()); if (step) { this.clip = copy(step); this.done(`${titleOf(step)} copied.`); } }
  onPaste(): void { if (this.clip) { const step = twin(this.clip); this.change(put(this.graph, step, this.get('/at')), step.uid); this.show(step.uid); } }

  // ---------------------------------------------------------------- the panel and the head
  onSettings(): void { this.unselect(); this.set('/open', true); }
  onClosePanel(): void { this.unselect(); }
  private unselect(): void { this.choose(''); this.freshen(); }
  onView(event: Event): void { this.view(this.value(event)); }
  private view(view: string): void { this.set('/view', view || 'edit'); if (view === 'runs') void this.readRuns(true); }
  onMore(event: Event): void {
    const action = this.value(event);
    if (action === 'run') void this.onRun();
    else if (action === 'settings') this.onSettings();
    else if (action === 'delete') this.askDelete();
    else if (action === 'reload') this.reload();
    else this.view(action);
  }
  /** What is stored now, for when somebody else changed it. */
  private reload(): void {
    const go = () => { this.component().discard(); void this.read(String(this.get('/id'))); };
    if (!this.component().unsaved()) { go(); return; }
    this.ask({title: 'Reload and lose your changes?', message: 'The workflow is read again as it is saved.', action: 'Reload', destructive: true, go});
  }
  private askDelete(): void {
    const id = this.get('/id'), name = this.get('/title');
    this.ask({title: `Delete ${name}?`, message: 'The workflow is removed. Its past runs stay.', action: 'Delete', destructive: true, go: async () => {
      try { await this.service().deleteWorkflow(id); this.done(`${name} deleted.`); this.component().discard(); this.navTo('workflows', {}, true); } catch (e) { this.report(e); }
    }});
  }
  onBack(): void { this.navTo('workflows'); }
  async onRun(): Promise<void> {
    try { const {run_id} = await this.service().runWorkflowNow(this.get('/id')); this.navTo('workflowRun', {id: run_id}); } catch (e) { this.report(e); }
  }

  // ---------------------------------------------------------------- saving
  private refuse(key: string, text: string, errors: Record<string, string> = {}): void {
    this.set('/view', 'edit'); this.set('/error', text); this.set('/errors', errors); this.redraw(key); this.choose(key); this.set('/open', true);
    if (key) { this.set('/panel/wrong', this.wrong.find(x => x.key === key)?.text || ''); this.show(key); }
  }
  private nameOf(key: string): string {
    const step = this.graph.steps.find(s => s.uid === key), branch = this.graph.branches.find(b => b.uid === key);
    return step ? `${placeOf(this.graph, key)} (${titleOf(step)})` : branch ? `Branch ${branch.key || 'without a key'}` : 'Workflow';
  }
  async onSave(): Promise<void> {
    this.settleTyping(); this.set('/error', ''); this.set('/errors', {});
    const g = this.graph, w = g.w, id = this.get('/id'), wrong = this.wrong.filter(x => x.level === 'error');
    if (!String(w.name).trim()) { this.refuse('', 'Give the workflow a name.', {name: 'Give the workflow a name.'}); return; }
    if (wrong.length) { this.refuse(wrong[0].key, wrong.map(x => `${this.nameOf(x.key)}: ${x.text}`).join('\n')); return; }
    this.set('/saving', true);
    try {
      const place = this.placeKey(), saved = await this.service().upsertWorkflow({...w, run_timeout_seconds: Number(w.run_timeout_seconds), max_parallel_items: Number(w.max_parallel_items), branches: wireBranches(g), steps: wireSteps(g, true)} as any, id || undefined);
      this.done(`${saved.name} saved.`); this.set('/fresh', false); this.fill(saved); this.reselect(place);
      if (!id) this.navTo('workflow', {id: saved.id}, true);
    } catch (e) {
      const errors = e instanceof AdminError ? e.fieldErrors : {}, key = Object.keys(errors)[0];
      this.report(e);
      if (key && key in w) this.refuse(OF_ITEMS.includes(key) && parts(g).loops ? EACH : '', this.get('/error'), errors);
    } finally { this.set('/saving', false); }
  }
  /** What is chosen, by its place: after a save the steps have new keys. */
  private placeKey(): string { const key = this.selected(); return this.graph.steps.some(s => s.uid === key) ? placeOf(this.graph, key) : this.graph.branches.find(b => b.uid === key)?.key.trim() || key; }
  private reselect(place: string): void {
    const g = this.graph, key = g.steps.find(s => placeOf(g, s.uid) === place)?.uid || g.branches.find(b => b.key === place)?.uid || (place === EACH ? EACH : '');
    if (key) { this.redraw(key); this.choose(key); }
  }
  onDiscard(): void {
    if (this.get('/fresh')) { this.onBack(); return; }
    this.ask({title: 'Discard changes?', message: 'The workflow goes back to what is saved.', action: 'Discard', destructive: true, go: () => { this.component().discard(); void this.read(String(this.get('/id'))); }});
  }
}
