import type Event from 'sap/ui/base/Event';
import Base from './Base';
import Beat from '../model/Beat';
import { cost, duration, statusText, tokens, triggerText, variant, when } from '../model/show';

const EMPTY = {title: '', agentId: 0, variant: 'neutral', statusText: '', facts: [], failure: '', plan: [], report: '', download: '', events: [], dropped: ''};
/** @namespace agent.console.controller */
export default class Run extends Base {
  private id = '';
  private live = false;
  private beat?: Beat;
  onInit(): void {
    this.start(EMPTY);
    this.onRoute(['run'], ({id}) => {
      this.id = id; this.live = false; this.model().setData({...this.model().getData(), ...EMPTY}); void this.read(); this.beat ??= new Beat(() => this.live ? this.read(true) : Promise.resolve(), 3000);
    });
    this.router().attachRouteMatched((event: Event) => { if (event.getParameter('name' as never) !== 'run') { this.beat?.stop(); this.beat = undefined; } });
  }
  onExit(): void { this.beat?.stop(); }
  private read(quiet = false): Promise<void> {
    return this.load(async current => {
      const r = await this.service().getRun(this.id); if (!current()) return;
      this.live = r.status === 'running';
      const facts = [['Started', when(r.started_at)], ['Took', duration(r.started_at, r.finished_at)], ['Started by', [triggerText(r.trigger), r.created_by].filter(Boolean).join(', ')], ['Tokens', tokens(r.usage)], ['Estimated cost', cost(r.cost)], ['Requests to the model', r.usage ? String(r.usage.requests) : '']];
      const icons: Record<string, string> = {tool: 'tool', note: 'info-circle', message: 'message-circle', delegation_start: 'robot'};
      this.model().setData({...this.model().getData(), title: r.agent_name || 'Run', agentId: r.agent_id || 0, variant: variant(r.status), statusText: statusText(r.status), facts: facts.filter(f => f[1]).map(([label, value]) => ({label, value})),
        failure: r.error || '', report: r.report?.body_md || r.report?.summary || (r.status === 'running' ? '' : r.summary || ''), download: this.service().runReportUrl(r.id),
        plan: (r.activity?.plan || []).map(p => ({content: p.content, icon: p.status === 'completed' ? 'circle-check' : p.status === 'in_progress' ? 'player-play' : 'clock', state: p.status === 'completed' ? 'Done' : p.status === 'in_progress' ? 'In progress' : 'Open'})),
        dropped: r.activity?.dropped ? `${r.activity.dropped} earlier steps are not kept.` : '',
        events: (r.activity?.events || []).map(e => ({heading: e.kind === 'tool' ? e.tool || 'Tool' : e.kind === 'delegation_start' ? `Handed to ${e.agent}` : e.agent || 'Agent', time: e.ts ? new Date(e.ts).toLocaleTimeString('en') : '', icon: icons[e.kind] || 'info-circle', variant: e.status === 'error' ? 'negative' : e.status === 'running' ? 'information' : 'default', detail: e.detail || '', output: e.output || ''}))});
    }, quiet);
  }
  onBack(): void { this.navTo('runs'); }
  onAgent(): void { this.navTo('agent', {id: this.get('/agentId')}); }
}
