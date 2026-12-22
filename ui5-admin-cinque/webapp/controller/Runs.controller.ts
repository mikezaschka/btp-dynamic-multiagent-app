import type Event from 'sap/ui/base/Event';
import Base from './Base';
import Beat from '../model/Beat';
import { cost, count, duration, statusText, variant, when } from '../model/show';
import type { JobRun, WorkflowRun } from '../shared/service/types';

/** @namespace agent.console.controller */
export default class Runs extends Base {
  private runs: (JobRun | WorkflowRun)[] = [];
  private beat?: Beat;
  /** The kind that is listed; the tab writes its own choice to the model first. */
  private shown = 'runs';
  onInit(): void {
    this.start({kind: 'runs', rows: [], total: 0, who: '', status: '', names: [], statuses: []});
    this.onRoute(['runs', 'workflowRuns'], (_, name) => {
      if (name !== this.shown) { this.shown = name; this.set('/rows', []); this.set('/kind', name); this.set('/who', ''); this.set('/status', ''); this.runs = []; }
      void this.read(); this.beat ??= new Beat(() => this.tick(), 5000);
    });
    this.router().attachRouteMatched((event: Event) => {
      if (!['runs', 'workflowRuns'].includes(event.getParameter('name' as never))) { this.beat?.stop(); this.beat = undefined; }
    });
  }
  onExit(): void { this.beat?.stop(); }
  /** Reads again only while something runs. */
  private tick(): Promise<void> { return this.runs.some(r => r.status === 'running') ? this.read() : Promise.resolve(); }
  private read(): Promise<void> {
    return this.load(async current => {
      const runs = this.get('/kind') === 'runs' ? await this.service().listRuns({limit: 200}) : await this.service().listWorkflowRuns({limit: 200});
      if (current()) { this.runs = runs; this.show(); }
    }, this.runs.length > 0);
  }
  private show(): void {
    const agents = this.get('/kind') === 'runs', nameOf = (r: JobRun | WorkflowRun) => agents ? (r as JobRun).agent_name : (r as WorkflowRun).workflow_name;
    const who = this.get('/who'), status = this.get('/status'), unique = (list: string[]) => [...new Set(list)].sort();
    this.set('/names', [{key: '', text: agents ? 'All agents' : 'All workflows'}, ...unique([...this.runs.map(nameOf), ...(who ? [who] : [])]).map(n => ({key: n, text: n}))]);
    this.set('/statuses', [{key: '', text: 'Every status'}, ...unique([...this.runs.map(r => r.status as string), ...(status ? [status] : [])]).map(s => ({key: s, text: statusText(s)}))]);
    this.set('/total', this.runs.length);
    this.set('/rows', this.runs.filter(r => (!who || nameOf(r) === who) && (!status || r.status === status)).map(r => ({
      id: r.id, href: agents ? `#/runs/${r.id}` : `#/workflow-runs/${r.id}`, name: nameOf(r) || 'Deleted', started: when(r.started_at), variant: variant(r.status), statusText: statusText(r.status),
      result: r.error || r.summary || '', took: duration(r.started_at, r.finished_at), tokens: r.usage ? count(r.usage.total_tokens) : '', cost: cost(r.cost)
    })));
  }
  onKind(event: Event): void { this.navTo(this.value(event)); }
  onFilter(event: Event): void { this.set((event.getSource() as any).getId().endsWith('who') ? '/who' : '/status', this.value(event)); this.show(); }
  onRefresh(): void { void this.read(); }
}
