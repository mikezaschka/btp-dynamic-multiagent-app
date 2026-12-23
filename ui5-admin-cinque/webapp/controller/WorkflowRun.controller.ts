import type Event from 'sap/ui/base/Event';
import Base from './Base';
import Beat from '../model/Beat';
import { drawRun, firstLook, itemName, metaOf, perItem, placeKey, runGraph, stepRuns, waitText } from '../model/runGraph';
import { cost, duration, statusText, tokens, triggerText, variant, when } from '../model/show';
import { placeOf, titleOf, type Graph } from '../model/workflowGraph';
import { answerProblem, canDecide, decidedText, deciderText, decisionBody, isInput, isRunLive, itemLabel, noteProblem } from '../shared/model/workflowApprovals';
import { AdminError } from '../shared/service/AdminService';
import type { WorkflowDetail, WorkflowRun as Run, WorkflowRunDetail } from '../shared/service/types';
import type { WorkflowApproval } from '../shared/service/workflowApprovalTypes';

const NO_PANEL = {key: '', heading: '', place: '', each: false, none: '', rows: [], variant: 'neutral', statusText: '', meta: '', error: '', output: ''};
const NO_APPROVAL = {id: '', status: '', text: '', input: false, waiting: false, decided: '', note: '', answer: '', error: '', noteError: '', answerError: '', sending: false};
const EMPTY = {ready: false, title: '', workflowId: 0, variant: 'neutral', statusText: '', summary: '', facts: [], failure: '', changed: false, waits: [], items: [], others: [], item: '', nodes: [], links: [], groups: [], open: false, panel: NO_PANEL, approval: NO_APPROVAL};

/**
 * A run on the picture of its workflow: the way of an item, what each step
 * did, and the decisions that wait for a person.
 *
 * @namespace agent.console.controller
 */
export default class WorkflowRun extends Base {
  private id = '';
  private live = false;
  private beat?: Beat;
  private data?: WorkflowRunDetail;
  private workflow?: WorkflowDetail;
  private graph: Graph = {w: {}, steps: [], branches: []};

  onInit(): void {
    this.start({...EMPTY});
    this.onRoute(['workflowRun'], ({id}) => {
      this.id = id; this.live = false; this.data = undefined; this.workflow = undefined; this.model().setData({...this.model().getData(), ...EMPTY}); void this.read();
      this.beat ??= new Beat(() => this.live ? this.read(true) : Promise.resolve(), 3000);
    });
    this.router().attachRouteMatched((event: Event) => { if (event.getParameter('name' as never) !== 'workflowRun') { this.beat?.stop(); this.beat = undefined; } });
  }
  onExit(): void { this.beat?.stop(); }
  private flow(): any { return this.byId('flow')?.getDomRef(); }
  private roomy(): boolean { return window.innerWidth >= 1200; }

  private read(quiet = false): Promise<void> {
    return this.load(async current => {
      const d = await this.service().getWorkflowRun(this.id), first = !this.data; if (!current()) return;
      // It may be deleted by now: the run is shown from its own steps then.
      if (first && d.run.workflow_id) this.workflow = await this.service().getWorkflow(d.run.workflow_id).catch(() => undefined);
      if (!current()) return;
      const {run: r, approvals = []} = d, {graph, changed} = runGraph(d, this.workflow);
      this.data = d; this.graph = graph; this.live = isRunLive(r.status, approvals);
      const facts = [['Started', when(r.started_at)], ['Ended', r.status === 'waiting' || !r.finished_at ? '' : when(r.finished_at)], ['Took', r.status === 'waiting' ? '' : duration(r.started_at, r.finished_at)], ['Started by', [triggerText(r.trigger), r.created_by].filter(Boolean).join(', ')], ['Tokens', tokens(r.usage)], ['Estimated cost', cost(r.cost)]];
      for (const [key, value] of Object.entries({title: r.workflow_name || 'Run', workflowId: this.workflow ? r.workflow_id : 0, variant: variant(r.status), statusText: statusText(r.status), summary: r.summary || '', failure: r.error || '', changed,
        facts: facts.filter(f => f[1]).map(([label, value]) => ({label, value})),
        waits: approvals.filter(canDecide).map(a => ({id: a.id, title: a.title, input: isInput(a), item: a.item_run_id || '', key: placeKey(a.branch_key, a.position), where: [itemLabel(a, d.items) ?? 'Main line', a.expires_at ? `${waitText(a)} until ${when(a.expires_at)}` : waitText(a)].join('. ')}))})) this.set(`/${key}`, value);
      if (first) {
        const look = firstLook(d); this.set('/item', look.item); this.choose(look.key); this.set('/open', this.roomy()); this.set('/ready', true);
        setTimeout(() => { if (current()) { this.flow()?.fit?.(); if (look.key) this.flow()?.reveal?.(look.key, true); } }, 80);
        void this.readOthers(r);
      } else this.choose(this.get('/panel/key'));
    }, quiet);
  }
  private async readOthers(run: Run): Promise<void> {
    if (!run.workflow_id) return;
    try {
      const runs = await this.service().listWorkflowRuns({workflowId: run.workflow_id, limit: 11}); if (run.id !== this.id) return;
      this.set('/others', runs.filter(r => r.id !== run.id).slice(0, 10).map(r => ({id: r.id, when: when(r.started_at), variant: variant(r.status), statusText: statusText(r.status),
        about: [triggerText(r.trigger), r.status === 'waiting' ? '' : duration(r.started_at, r.finished_at), r.items_total ? `${r.items_succeeded} of ${r.items_total} items` : ''].filter(Boolean).join(', ')})));
    } catch { /* The run itself is there. */ }
  }

  // ---------------------------------------------------------------- the picture and the panel
  /** Shows a step for the chosen item, or the run when there is no step. */
  private choose(key: string): void {
    const d = this.data!, g = this.graph, item = this.get('/item'), step = g.steps.find(s => s.uid === key), at = step ? key : '';
    const {nodes, links, groups} = drawRun(d, g, item, at); this.set('/nodes', nodes); this.set('/links', links); this.set('/groups', groups);
    this.set('/items', !d.items.length ? [] : [{id: '', title: 'All items', about: '', variant: 'neutral', statusText: '', selected: !item}, ...d.items.map(i => ({id: i.id, title: itemName(i), about: i.error || (i.status === 'skipped' ? 'Succeeded in an earlier run' : i.branches.join(', ')), variant: variant(i.status), statusText: statusText(i.status), selected: i.id === item}))]);
    if (!step) { this.set('/panel', {...NO_PANEL, heading: `Run of ${when(d.run.started_at)}`}); this.set('/approval', {...NO_APPROVAL}); return; }
    const each = perItem(g, key), runs = stepRuns(d, key), run = each && !item ? undefined : runs.find(s => !each || s.item_run_id === item), rows = each && !item ? runs : [];
    this.set('/panel', {...NO_PANEL, key, heading: titleOf(step), place: placeOf(g, key), each, none: run || rows.length ? '' : each && item ? 'This step did not run for this item.' : 'This step did not run.',
      rows: rows.map(s => ({id: s.item_run_id, title: itemName(d.items.find(i => i.id === s.item_run_id)!), meta: s.status === 'waiting' ? '' : metaOf(s), variant: variant(s.status), statusText: statusText(s.status)})),
      ...(run ? {variant: variant(run.status), statusText: statusText(run.status), meta: metaOf(run), error: run.error || '', output: run.output || ''} : {})});
    const a = run && d.approvals?.find(x => x.step_run_id === run.id); void this.showApproval(a);
  }
  /** What waits is read once: a poll leaves what somebody types alone. */
  private async showApproval(a?: WorkflowApproval): Promise<void> {
    const now = this.get('/approval'); if (a && now.id === a.id && now.status === a.status) return;
    this.set('/approval', {...NO_APPROVAL}); if (!a) return;
    try {
      const full = await this.service().getWorkflowApproval(a.id), key = this.get('/panel/key'); if (key !== placeKey(a.branch_key, a.position) || (a.item_run_id || '') !== (this.get('/panel/each') ? this.get('/item') : '')) return;
      const decided = decidedText(full);
      this.set('/approval', {...NO_APPROVAL, id: full.id, status: full.status, text: full.text || '', input: isInput(full), waiting: canDecide(full), note: full.note || '', answer: full.answer || '',
        decided: !decided ? (full.expires_at ? `Expires ${when(full.expires_at)}` : '') : decided.key === 'approvalDecidedBy' ? `${deciderText(decided.by, decided.name, this.text)}, ${when(decided.at)}` : `Expired ${when(decided.at)}`});
    } catch (e) { this.report(e); }
  }
  onSelect(): void {
    const row = [...this.get('/nodes'), ...this.get('/groups')].find((r: any) => r.selected); this.choose(row?.key || ''); this.set('/open', !!row || this.roomy());
  }
  private look(item: string, key: string): void { this.set('/item', item); this.choose(key); this.set('/open', true); if (key) setTimeout(() => this.flow()?.reveal?.(key, true), 100); }
  onItem(event: Event): void { this.look(this.row(event).id, this.get('/panel/key')); }
  onItemChange(event: Event): void { this.look(this.value(event), this.get('/panel/key')); }
  onWait(event: Event): void { const {item, key} = this.row(event); this.look(item, key); }
  onFirstWait(): void { const {item, key} = this.get('/waits/0'); this.look(item, key); }
  onDetails(): void { this.choose(''); this.set('/open', true); }
  onClosePanel(): void { this.choose(''); this.set('/open', false); }

  // ---------------------------------------------------------------- the decision
  onReject(): void { void this.decide('reject'); }
  onApprove(): void { void this.decide(this.get('/approval/input') ? 'answer' : 'approve'); }
  private async decide(decision: 'approve' | 'reject' | 'answer'): Promise<void> {
    const {id, note, answer, sending, input} = this.get('/approval'); if (sending) return;
    const typed = String(answer).trim(), wrongNote = noteProblem(note), wrongAnswer = decision === 'answer' ? answerProblem(typed) : '';
    this.set('/approval/noteError', wrongNote ? this.text(wrongNote) : ''); this.set('/approval/answerError', wrongAnswer ? this.text(wrongAnswer) : '');
    if (wrongNote || wrongAnswer) return;
    this.set('/approval/sending', true);
    try {
      await this.service().decideWorkflowApproval(id, decisionBody(decision, note, typed));
      this.done({approve: 'Approved.', reject: input ? 'Declined.' : 'Rejected.', answer: 'Answer sent.'}[decision]); await this.read(true);
    } catch (e) {
      if (e instanceof AdminError && (e.status === 409 || e.status === 404)) { await this.read(true); this.set('/error', e.detail); }
      else if (e instanceof AdminError && e.status === 401) this.report(e);
      else this.set('/approval/error', this.message(e));
    } finally { this.set('/approval/sending', false); }
  }
  onBack(): void { this.navTo('workflowRuns'); }
  onWorkflow(): void { this.navTo('workflow', {id: this.get('/workflowId')}); }
  onView(event: Event): void { if (this.value(event) === 'edit') { (event.getSource() as any).setValue('runs'); this.onWorkflow(); } }
}
