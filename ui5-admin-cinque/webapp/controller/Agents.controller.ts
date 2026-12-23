import type Event from 'sap/ui/base/Event';
import Desk from './Desk';
import { troubles } from '../model/health';
import { serverView } from '../model/server';
import type { Agent } from '../shared/service/types';

/**
 * The agents: the list, and beside it the agent that is open (the view Agent).
 *
 * @namespace agent.console.controller
 */
export default class Agents extends Desk {
  private agents: Agent[] = [];
  private trouble = new Map<string, string[]>();

  onInit(): void { this.start({groups: [], total: 0, query: '', filter: 'all', trouble: ''}); this.desk('agents', 'agent'); }

  protected read(quiet = false): Promise<void> {
    return this.load(async current => {
      const agents = await this.service().listAgents();
      if (current()) { this.agents = agents; this.show(); }
      void this.check();
    }, quiet);
  }
  /** Beside the list: it asks each destination, which takes longer. */
  private async check(): Promise<void> {
    try { this.trouble = troubles(await this.service().credentialHealth()); } catch { this.trouble = new Map(); }
    const names = this.agents.filter(a => a.enabled && this.trouble.has(a.name)).map(a => a.name);
    this.set('/trouble', !names.length ? '' : names.length === 1 ? `${names[0]} cannot reach everything it uses.` : `${names.length} agents cannot reach everything they use.`); this.show();
  }
  private show(): void {
    const q = String(this.get('/query')).trim().toLowerCase(), filter = this.get('/filter');
    const rows = this.agents
      .filter(a => filter === 'on' ? a.enabled : filter === 'off' ? !a.enabled : filter === 'chat' ? a.expose_chat : filter === 'api' ? a.expose_api : filter === 'trouble' ? this.trouble.has(a.name) : true)
      .filter(a => !q || `${a.name} ${a.description} ${a.mcp_servers.map(s => serverView(s, this.text).title).join(' ')}`.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name));
    const groups = [['Enabled', rows.filter(a => a.enabled)], ['Disabled', rows.filter(a => !a.enabled)]] as [string, Agent[]][];
    this.set('/total', this.agents.length);
    this.set('/groups', groups.filter(([, r]) => r.length).map(([name, r]) => ({name, count: r.length, rows: r.map(a => ({...a, trouble: (this.trouble.get(a.name) || []).join(' ')}))})));
  }
  onFilter(event: Event): void {
    this.set((event.getSource() as any).getId().endsWith('search') ? '/query' : '/filter', this.value(event)); this.show();
  }
  onTrouble(): void { this.set('/filter', 'trouble'); this.show(); }
  onCreate(): void { this.navTo('agent', {id: 'new'}); }
}
