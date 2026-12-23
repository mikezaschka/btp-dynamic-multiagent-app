import type Event from 'sap/ui/base/Event';
import Base from './Base';
import Beat from '../model/Beat';
import { troubles } from '../model/health';
import { allRuns, attention, latest, month, READ, week, type AnyRun } from '../model/home';
import { count } from '../model/show';
import { AdminError } from '../shared/service/AdminService';

const HIDDEN = 'console-start-hidden', MOST = 8;
const kept = (key: string): boolean => { try { return localStorage.getItem(key) === 'true'; } catch { return false; } };
const keep = (key: string): void => { try { localStorage.setItem(key, 'true'); } catch { /* A private window asks again. */ } };

/**
 * The first page: what needs a person, what ran, and what is still to be set up.
 *
 * @namespace agent.console.controller
 */
export default class Home extends Base {
  private beat?: Beat;
  onInit(): void {
    this.start({numbers: [], attention: [], more: 0, runs: [], steps: [], start: false, known: false});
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
        part('the cost', s.getCostMonths(1)), part('the models', s.getModel()), part('the services', s.listODataServices()), part('the queries', s.listInaQueries())]);
      if (!current()) return;
      const runs = allRuns(jobs || [], flows || []), read = !!jobs && !!flows, on = (agents || []).filter(a => a.enabled).length;
      const show = (trouble: Map<string, string[]>) => { const all = attention(waiting || [], agents || [], trouble, runs); this.set('/attention', all.slice(0, MOST)); this.set('/more', Math.max(0, all.length - MOST)); };
      this.set('/numbers', [
        {label: 'Waiting for a person', value: waiting ? count(waiting.length) : '–', note: waiting?.length ? 'In workflows' : 'Nothing waits'},
        {label: 'Runs in 7 days', ...(read ? week(runs, (jobs!.length === READ || flows!.length === READ)) : {value: '–', note: 'Could not be read'})},
        {label: 'Cost this month', ...month(months)},
        {label: 'Agents', value: agents ? count(agents.length) : '–', note: !agents ? 'Could not be read' : on === agents.length ? 'All enabled' : `${count(on)} of ${count(agents.length)} enabled`}
      ]);
      this.set('/runs', latest(runs, MOST)); if (!this.get('/known')) show(new Map()); this.steps(!!model?.available.length, !!(services?.length || queries?.length), on > 0, runs, missing.length > 0);
      if (missing.length) setTimeout(() => this.set('/error', `Could not read ${missing.join(', ')}. The rest is as it is now.`));
      // It asks every destination: the page does not wait for it.
      void health.then(h => { if (current()) { show(h ? troubles(h) : new Map()); this.set('/known', true); } }, () => undefined);
    }, quiet);
  }
  private steps(model: boolean, source: boolean, agent: boolean, runs: AnyRun[], unsure: boolean): void {
    const steps = [
      {done: model, title: 'Connect a model', detail: 'SAP AI Core, or a provider with a key of your own.', href: '#/settings?tab=models'},
      {done: source, title: 'Register a data source', detail: 'An OData service or an SAP query agents may read.', href: '#/odata-services'},
      {done: agent, title: 'Create an agent', detail: 'What it is for, what it is told, and what it can use.', href: '#/agents/new'},
      {done: runs.length > 0, title: 'Let it work', detail: 'Start it from its page, or build a workflow around it.', href: '#/agents'}
    ];
    this.set('/steps', steps.map(step => ({...step, icon: step.done ? 'circle-check' : 'arrow-right', state: step.done ? 'Done' : ''}))); this.set('/start', !unsure && steps.some(step => !step.done) && !kept(HIDDEN));
  }
  onHide(): void { keep(HIDDEN); this.set('/start', false); }
  onTour(): void { this.component().app().setProperty('/tour/open', true); }
}
