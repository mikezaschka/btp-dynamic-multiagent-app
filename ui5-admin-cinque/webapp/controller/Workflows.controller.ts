import type Event from 'sap/ui/base/Event';
import Base from './Base';
import { statusText, variant, when } from '../model/show';

/** @namespace agent.console.controller */
export default class Workflows extends Base {
  onInit(): void { this.start({rows: []}); this.onRoute(['workflows'], () => void this.read()); }
  private read(): Promise<void> {
    return this.load(async current => {
      const [workflows, runs] = await Promise.all([this.service().listWorkflows(), this.service().listWorkflowRuns({limit: 200}).catch(() => [])]);
      if (!current()) return;
      this.set('/rows', workflows.map(w => {
        const last = runs.find(r => r.workflow_id === w.id);
        return {...w, last: last ? {id: last.id, variant: variant(last.status), text: statusText(last.status), when: when(last.started_at)} : null};
      }).sort((a, b) => a.name.localeCompare(b.name)));
    }, this.get('/rows').length > 0);
  }
  onCreate(): void { this.navTo('workflow', {id: 'new'}); }
  async onRowMenu(event: Event): Promise<void> {
    const w = this.row(event);
    if (this.value(event) === 'run') {
      try { const {run_id} = await this.service().runWorkflowNow(w.id); this.navTo('workflowRun', {id: run_id}); } catch (e) { this.report(e); }
      return;
    }
    this.ask({title: `Delete ${w.name}?`, message: 'The workflow is removed. Its past runs stay.', action: 'Delete', destructive: true, go: async () => {
      try { await this.service().deleteWorkflow(w.id); this.done(`${w.name} deleted.`); await this.read(); } catch (e) { this.report(e); }
    }});
  }
}
