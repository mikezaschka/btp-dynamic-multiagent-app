import type Event from 'sap/ui/base/Event';
import Base from './Base';
import type { Skill } from '../shared/service/types';

/** @namespace agent.console.controller */
export default class Skills extends Base {
  private skills: (Skill & {users: string})[] = [];
  onInit(): void { this.start({rows: [], total: 0, query: ''}); this.onRoute(['skills'], () => void this.read()); }
  private read(): Promise<void> {
    return this.load(async current => {
      const [skills, agents] = await Promise.all([this.service().listSkills(), this.service().listAgents()]);
      if (!current()) return;
      this.skills = skills.map(s => ({...s, users: agents.filter(a => a.skills.includes(s.name)).map(a => a.name).join(', ')})).sort((a, b) => a.name.localeCompare(b.name));
      this.show();
    }, this.skills.length > 0);
  }
  private show(): void {
    const q = String(this.get('/query')).trim().toLowerCase();
    this.set('/total', this.skills.length);
    this.set('/rows', this.skills.filter(s => !q || `${s.name} ${s.description}`.toLowerCase().includes(q)));
  }
  onFilter(event: Event): void { this.set('/query', this.value(event)); this.show(); }
  onCreate(): void { this.navTo('skill', {id: 'new'}); }
  onDelete(event: Event): void {
    const skill = this.row(event);
    this.ask({title: `Delete ${skill.name}?`, message: skill.users ? `These agents lose it: ${skill.users}.` : 'No agent uses it.', action: 'Delete', destructive: true, go: async () => {
      try { this.outcome(`${skill.name} deleted`, await this.service().deleteSkill(skill.id)); await this.read(); } catch (e) { this.report(e); }
    }});
  }
}
