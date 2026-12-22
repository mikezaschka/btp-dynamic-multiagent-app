import type Event from 'sap/ui/base/Event';
import Base from './Base';
import { serverView } from '../model/server';
import type { Agent } from '../shared/service/types';

/** Under this width of the place the list and the agent stand one after the other. */
const SIDE_BY_SIDE = 800;

/**
 * The agents: the list, and beside it the agent that is open (the view Agent).
 * Both addresses lead here, so the list stays as it is while agents are opened.
 *
 * @namespace agent.console.controller
 */
export default class Agents extends Base {
  private agents: Agent[] = [];
  /** True while an address of this place is open. */
  private here = false;
  private room?: ResizeObserver;

  onInit(): void {
    this.start({groups: [], total: 0, query: '', filter: 'all'});
    this.onRoute(['agents', 'agent'], args => {
      const open = String(args.id || ''), inside = this.here; this.here = true;
      this.component().app().setProperty('/desk/open', open);
      if (!open) this.component().app().setProperty('/desk/full', false);
      // Read when the reader comes from somewhere else: moving from agent to agent leaves the list alone.
      if (!inside) void this.read();
    });
    this.router().attachRouteMatched((event: Event) => { if (!['agents', 'agent'].includes(event.getParameter('name' as never))) this.here = false; });
    for (const part of ['wide', 'full', 'open']) this.component().app().bindProperty(`/desk/${part}`).attachChange(() => this.arrange());
    this.component().agentsChanged = () => void this.read(true);
  }
  /**
   * Which columns are in view. Set at the element itself: drawing the columns
   * again takes the view in them out of the page for a moment, and with it the
   * focus and how far it was scrolled.
   */
  private arrange(): void {
    const {wide, full, open} = this.component().app().getProperty('/desk'), columns = this.byId('columns') as any;
    const layout = wide ? (full ? 'second-full' : 'two') : open ? 'second-full' : 'one', dom = columns.getDomRef();
    columns.setProperty('layout', layout, true); if (dom) dom.layout = layout;
  }
  onAfterRendering(): void {
    const place = this.byId('columns')!.getDomRef()!;
    const measure = () => { if (place.clientWidth) this.component().app().setProperty('/desk/wide', place.clientWidth >= SIDE_BY_SIDE); };
    this.room?.disconnect(); this.room = new ResizeObserver(measure); this.room.observe(place); measure(); this.arrange();
  }
  onExit(): void { this.room?.disconnect(); }

  private read(quiet = false): Promise<void> {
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
