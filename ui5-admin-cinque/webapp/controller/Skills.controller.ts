import type Event from 'sap/ui/base/Event';
import Desk from './Desk';
import type { Skill } from '../shared/service/types';

/**
 * The skills: the list, and beside it the skill that is open (the view Skill).
 *
 * @namespace agent.console.controller
 */
export default class Skills extends Desk {
  private skills: (Skill & {users: number})[] = [];

  onInit(): void { this.start({groups: [], total: 0, query: ''}); this.desk('skills', 'skill'); }

  protected read(quiet = false): Promise<void> {
    return this.load(async current => {
      const [skills, agents] = await Promise.all([this.service().listSkills(), this.service().listAgents()]);
      if (!current()) return;
      this.skills = skills.map(s => ({...s, users: agents.filter(a => a.skills.includes(s.name)).length})).sort((a, b) => a.name.localeCompare(b.name));
      this.show();
    }, quiet);
  }
  private show(): void {
    const q = String(this.get('/query')).trim().toLowerCase();
    const rows = this.skills.filter(s => !q || `${s.name} ${s.description}`.toLowerCase().includes(q));
    const groups = [['Used by agents', rows.filter(s => s.users)], ['Not used', rows.filter(s => !s.users)]] as [string, typeof rows][];
    this.set('/total', this.skills.length);
    this.set('/groups', groups.filter(([, r]) => r.length).map(([name, r]) => ({name, count: r.length, rows: r.map(({id, name, description}) => ({id, name, description}))})));
  }
  onFilter(event: Event): void { this.set('/query', this.value(event)); this.show(); }
  onCreate(): void { this.navTo('skill', {id: 'new'}); }
}
