import type Event from 'sap/ui/base/Event';
import Base from './Base';
import { serverView } from '../model/server';
import type { Agent } from '../shared/service/types';

/** Who can call an agent, as short labels. */
export function reachOf(a: Agent): {text: string; variant: string}[] {
  return [
    a.tier === 'advanced' && {text: 'Advanced', variant: 'default'}, a.expose_chat && {text: 'Chat', variant: 'secondary'}, a.expose_api && {text: 'Run endpoint', variant: 'secondary'},
    a.expose_invoke && {text: 'Invoke API', variant: 'secondary'}, a.expose_joule && {text: 'Joule', variant: 'secondary'},
    a.share_tools && {text: 'Shares tools', variant: 'outline'}, a.channel_safe && {text: 'Safe for channels', variant: 'outline'}
  ].filter(Boolean) as {text: string; variant: string}[];
}

/** @namespace agent.console.controller */
export default class Agents extends Base {
  private agents: Agent[] = [];
  onInit(): void { this.start({rows: [], total: 0, query: '', filter: 'all'}); this.onRoute(['agents'], () => void this.read()); }

  private read(): Promise<void> {
    return this.load(async current => {
      const agents = await this.service().listAgents();
      if (current()) { this.agents = agents; this.show(); }
    }, this.agents.length > 0);
  }
  private show(): void {
    const q = String(this.get('/query')).trim().toLowerCase(), filter = this.get('/filter');
    const rows = this.agents.map(a => ({...a, tools: a.mcp_servers.map(s => serverView(s, this.text).title).join(', '), reach: reachOf(a), model: a.model_name || 'Default', canRun: a.enabled && a.expose_api}))
      .filter(a => filter === 'on' ? a.enabled : filter === 'off' ? !a.enabled : filter === 'chat' ? a.expose_chat : filter === 'api' ? a.expose_api : true)
      .filter(a => !q || `${a.name} ${a.description} ${a.tools}`.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name));
    this.set('/total', this.agents.length); this.set('/rows', rows);
  }
  onFilter(event: Event): void {
    this.set((event.getSource() as any).getId().endsWith('search') ? '/query' : '/filter', this.value(event)); this.show();
  }
  onCreate(): void { this.navTo('agent', {id: 'new'}); }
  async onRowMenu(event: Event): Promise<void> {
    const agent = this.row(event) as Agent;
    switch (this.value(event)) {
      case 'copy': return this.navTo('agent', {id: 'new', '?query': {from: String(agent.id)}});
      case 'run':
        try { const {run_id} = await this.service().runNow(agent.id); this.navTo('run', {id: run_id}); } catch (e) { this.report(e); }
        return;
      case 'delete':
        this.ask({title: `Delete ${agent.name}?`, message: 'The agent and its settings are removed. Its past runs stay.', action: 'Delete', destructive: true, go: () => void this.remove(agent)});
    }
  }
  private async remove(agent: Agent): Promise<void> {
    try { this.outcome(`${agent.name} deleted`, await this.service().deleteAgent(agent.id)); await this.read(); } catch (e) { this.report(e); }
  }
}
