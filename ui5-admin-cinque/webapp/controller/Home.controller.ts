import type Event from 'sap/ui/base/Event';
import Base from './Base';
import Beat from '../model/Beat';
import { troubles } from '../model/health';
import { allRuns, attention, busiest, days, latest, month, READ, span, usage, week, type Tile } from '../model/home';
import { count } from '../model/show';
import { AdminError } from '../shared/service/AdminService';

const MOST = 6;

/**
 * The first page: what needs a person, what ran, and what is still to be set up.
 *
 * @namespace agent.console.controller
 */
export default class Home extends Base {
  private beat?: Beat;
  onInit(): void {
    this.start({numbers: [], days: [], busiest: [], usage: {series: []}, span: '', attention: [], more: 0, runs: [], steps: [], start: false, known: false});
    this.onRoute(['home'], () => { void this.read(this.get('/known')); this.beat ??= new Beat(() => this.read(true), 15000); });
    this.router().attachRouteMatched((event: Event) => { if (event.getParameter('name' as never) !== 'home') { this.beat?.stop(); this.beat = undefined; } });
  }
  onExit(): void { this.beat?.stop(); }

  private read(quiet = false): Promise<void> {
    return this.load(async current => {
      const s = this.service(), missing: string[] = [];
      // One part that cannot be read leaves the others.
      const part = <T>(what: string, call: Promise<T>) => call.catch((e): undefined => { if (e instanceof AdminError && [401, 403].includes(e.status)) throw e; missing.push(what); return undefined; });
      const health = part('the sign-ins', s.credentialHealth());
      const [agents, jobs, flows, waiting, months, model, services, queries] = await Promise.all([part('the agents', s.listAgents()), part('the runs', s.listRuns({limit: READ})), part('the workflow runs', s.listWorkflowRuns({limit: READ})), part('what waits', s.getWorkflowApprovals()),
        part('the cost', s.getCostMonths(6)), part('the models', s.getModel()), part('the services', s.listODataServices()), part('the queries', s.listInaQueries())]);
      if (!current()) return;
      const runs = allRuns(jobs || [], flows || []), read = !!jobs && !!flows, on = (agents || []).filter(a => a.enabled).length;
      const show = (trouble: Map<string, string[]>) => { const all = attention(waiting || [], agents || [], trouble, runs); this.set('/attention', all.slice(0, MOST)); this.set('/more', Math.max(0, all.length - MOST)); };
      const full = jobs?.length === READ || flows?.length === READ, tiles: Tile[] = [
        {label: 'Waiting for a person', value: waiting ? count(waiting.length) : '–', note: !waiting ? 'Could not be read' : waiting.length ? 'In workflows' : 'Nothing waits', href: waiting?.length === 1 ? `workflow-runs/${waiting[0].workflow_run_id}` : 'workflow-runs'},
        {label: 'Runs in 7 days', ...(read ? week(runs, full) : {value: '–', note: 'Could not be read'}), href: jobs?.length || !flows?.length ? 'runs' : 'workflow-runs'},
        {label: 'Cost this month', ...month(months), href: 'settings?tab=cost'},
        {label: 'Agents', value: agents ? count(agents.length) : '–', note: !agents ? 'Could not be read' : on === agents.length ? 'All enabled' : `${count(on)} of ${count(agents.length)} enabled`, href: 'agents'}
      ];
      this.put('/numbers', tiles); this.put('/days', read ? days(runs) : []); this.put('/busiest', read ? busiest(runs) : []); this.put('/usage', usage(months)); this.set('/span', span(runs, full));
      this.set('/runs', latest(runs, MOST)); if (!this.get('/known')) show(new Map()); this.steps(!!model?.available.length, !!(services?.length || queries?.length), on > 0, runs.length > 0, missing.length > 0);
      if (missing.length) setTimeout(() => this.set('/error', `Could not read ${missing.join(', ')}. The rest is as it is now.`));
      // It asks every destination: the page does not wait for it.
      void health.then(h => { if (current()) { show(h ? troubles(h) : new Map()); this.set('/known', true); } }, () => undefined);
    }, quiet);
  }
  /** A chart that gets the same figures again is not drawn again. */
  private put(path: string, value: unknown): void { if (JSON.stringify(this.get(path)) !== JSON.stringify(value)) this.set(path, value); }
  /** They go by themselves once an agent has worked. A data source is only for agents that read from SAP. */
  private steps(model: boolean, source: boolean, agent: boolean, ran: boolean, unsure: boolean): void {
    const steps = [
      {done: model, title: 'Connect a model', detail: 'SAP AI Core, or a provider with a key of your own.', href: '#/settings?tab=models'},
      {done: source, title: 'Register a data source', detail: 'For agents that read from SAP: an OData service or a query.', href: '#/odata-services'},
      {done: agent, title: 'Create an agent', detail: 'What it is for, what it is told, and what it can use.', href: '#/agents/new'},
      {done: ran, title: 'Let it work', detail: 'Start it from its page, or build a workflow around it.', href: '#/agents'}
    ];
    this.set('/steps', steps.map(step => ({...step, icon: step.done ? 'circle-check' : 'arrow-right', state: step.done ? 'Done' : ''}))); this.set('/start', !unsure && !(model && agent && ran));
  }
  onTile(event: Event): void { window.location.hash = `#/${this.row(event).href}`; }
  onTour(): void { this.component().app().setProperty('/tour/open', true); }
}
