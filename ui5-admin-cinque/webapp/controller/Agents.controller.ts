import type Event from 'sap/ui/base/Event';
import Desk from './Desk';
import { serverView } from '../model/server';
import type { Agent } from '../shared/service/types';

/**
 * The agents: the list, and beside it the agent that is open (the view Agent).
 *
 * @namespace agent.console.controller
 */
export default class Agents extends Desk {
  private agents: Agent[] = [];

  onInit(): void { this.start({groups: [], total: 0, query: '', filter: 'all'}); this.desk('agents', 'agent'); }

  protected read(quiet = false): Promise<void> {
    return this.load(async current => {
      const agents = await this.service().listAgents();
      if (current()) { this.agents = agents; this.show(); }
    }, quiet);
  }
  private show(): void {
    const q = String(this.get('/query')).trim().toLowerCase(), filter = this.get('/filter');
    const rows = this.agents
      .filter(a => filter === 'on' ? a.enabled : filter === 'off' ? !a.enabled : filter === 'chat' ? a.expose_chat : filter === 'api' ? a.expose_api : true)
      .filter(a => !q || `${a.name} ${a.description} ${a.mcp_servers.map(s => serverView(s, this.text).title).join(' ')}`.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name));
    const groups = [['Enabled', rows.filter(a => a.enabled)], ['Disabled', rows.filter(a => !a.enabled)]] as [string, Agent[]][];
    this.set('/total', this.agents.length);
    this.set('/groups', groups.filter(([, r]) => r.length).map(([name, r]) => ({name, count: r.length, rows: r})));
  }
  onFilter(event: Event): void {
    this.set((event.getSource() as any).getId().endsWith('search') ? '/query' : '/filter', this.value(event)); this.show();
  }
  onCreate(): void { this.navTo('agent', {id: 'new'}); }
}
