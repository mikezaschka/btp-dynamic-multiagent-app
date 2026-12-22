import type Event from 'sap/ui/base/Event';
import Base from './Base';
import Beat from '../model/Beat';
import { cost, count, duration, statusText, tokens, triggerText, variant, when } from '../model/show';
import { answerProblem, canDecide, decidedText, deciderText, decisionBody, isInput, isRunLive, itemLabel, noteProblem, statusTextKey } from '../shared/model/workflowApprovals';
import { AdminError } from '../shared/service/AdminService';
import type { WorkflowStepRun } from '../shared/service/types';
import type { WorkflowApproval } from '../shared/service/workflowApprovalTypes';

const EMPTY = {title: '', workflowId: 0, variant: 'neutral', statusText: '', summary: '', facts: [], failure: '', approvals: [], main: [], items: []};
/** @namespace agent.console.controller */
export default class WorkflowRun extends Base {
  private id = '';
  private live = false;
  private beat?: Beat;
  onInit(): void {
    this.start({...EMPTY, approval: {open: false}});
    this.onRoute(['workflowRun'], ({id}) => {
      this.id = id; this.live = false; this.model().setData({...this.model().getData(), ...EMPTY, approval: {open: false}}); void this.read(); this.beat ??= new Beat(() => this.live ? this.read(true) : Promise.resolve(), 3000);
    });
    this.router().attachRouteMatched((event: Event) => { if (event.getParameter('name' as never) !== 'workflowRun') { this.beat?.stop(); this.beat = undefined; } });
  }
  onExit(): void { this.beat?.stop(); }

  private step = (s: WorkflowStepRun, after = false) => ({id: s.id, heading: `${s.branch_key ? `${s.branch_key}, ` : after ? 'After the branches, ' : ''}step ${s.position}: ${s.agent_name}`.replace(/^./, c => c.toUpperCase()), variant: variant(s.status), statusText: statusText(s.status), error: s.error || '', output: s.output || '',
    meta: [duration(s.started_at, s.finished_at), s.usage ? `${count(s.usage.total_tokens)} tokens` : '', cost(s.cost)].filter(Boolean).join(', ')});
  private read(quiet = false): Promise<void> {
    return this.load(async current => {
      const {run: r, items, steps, approvals = []} = await this.service().getWorkflowRun(this.id); if (!current()) return;
      this.live = isRunLive(r.status, approvals);
      const facts = [['Started', when(r.started_at)], ['Took', r.status === 'waiting' ? '' : duration(r.started_at, r.finished_at)], ['Started by', [triggerText(r.trigger), r.created_by].filter(Boolean).join(', ')], ['Tokens', tokens(r.usage)], ['Estimated cost', cost(r.cost)]];
      const byPlace = (a: WorkflowStepRun, b: WorkflowStepRun) => Date.parse(a.started_at || '') - Date.parse(b.started_at || '') || a.position - b.position;
      this.model().setData({...this.model().getData(), title: r.workflow_name || 'Run', workflowId: r.workflow_id || 0, variant: variant(r.status), statusText: statusText(r.status), summary: r.summary || '', failure: r.error || '',
        facts: facts.filter(f => f[1]).map(([label, value]) => ({label, value})), main: steps.filter(s => !s.item_run_id).sort(byPlace).map(s => this.step(s)),
        items: items.map(i => ({id: i.id, title: i.title || i.item_key, variant: variant(i.status), statusText: statusText(i.status), error: i.error || '', meta: i.branches.length ? `Sent to ${i.branches.join(', ')}` : '', steps: steps.filter(s => s.item_run_id === i.id).sort(byPlace).map(s => this.step(s, !s.branch_key))})),
        approvals: approvals.map(a => {
          const decided = decidedText(a), key = statusTextKey(a.status, a.kind);
          return {id: a.id, title: a.title, icon: isInput(a) ? 'message-circle' : 'shield-check', where: itemLabel(a, items) ?? 'Main line', variant: variant(a.status), statusText: key ? this.text(key) : statusText(a.status), waiting: canDecide(a),
            decided: !decided ? (a.expires_at ? `Expires ${when(a.expires_at)}` : '') : decided.key === 'approvalDecidedBy' ? `${deciderText(decided.by, decided.name, this.text)}, ${when(decided.at)}` : `Expired ${when(decided.at)}`};
        })});
    }, quiet);
  }

  async onOpenApproval(event: Event): Promise<void> {
    try { this.show(await this.service().getWorkflowApproval(this.row(event).id)); } catch (e) { this.report(e); }
  }
  private show(a: WorkflowApproval): void {
    this.set('/approval', {open: true, id: a.id, title: a.title, text: a.text || '', input: isInput(a), waiting: canDecide(a), note: a.note || '', answer: a.answer || '', error: '', noteError: '', answerError: '', sending: false});
  }
  onCloseApproval(): void { this.set('/approval/open', false); }
  onReject(): void { void this.decide('reject'); }
  onApprove(): void { void this.decide(this.get('/approval/input') ? 'answer' : 'approve'); }
  private async decide(decision: 'approve' | 'reject' | 'answer'): Promise<void> {
    const {id, note, answer, sending} = this.get('/approval'); if (sending) return;
    const typed = String(answer).trim(), wrongNote = noteProblem(note), wrongAnswer = decision === 'answer' ? answerProblem(typed) : '';
    this.set('/approval/noteError', wrongNote ? this.text(wrongNote) : ''); this.set('/approval/answerError', wrongAnswer ? this.text(wrongAnswer) : '');
    if (wrongNote || wrongAnswer) return;
    this.set('/approval/sending', true);
    try {
      await this.service().decideWorkflowApproval(id, decisionBody(decision, note, typed));
      this.set('/approval/open', false); this.done({approve: 'Approved.', reject: this.get('/approval/input') ? 'Declined.' : 'Rejected.', answer: 'Answer sent.'}[decision]);
      await this.read(true);
    } catch (e) {
      if (e instanceof AdminError && (e.status === 409 || e.status === 404)) { this.set('/approval/open', false); await this.read(true); this.set('/error', e.detail); }
      else if (e instanceof AdminError && e.status === 401) this.report(e);
      else this.set('/approval/error', this.message(e));
    } finally { this.set('/approval/sending', false); }
  }
  onBack(): void { this.navTo('workflowRuns'); }
  onWorkflow(): void { this.navTo('workflow', {id: this.get('/workflowId')}); }
}
