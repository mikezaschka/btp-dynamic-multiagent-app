import Base from './Base';

/** @namespace agent.console.controller */
export default class Skill extends Base {
  onInit(): void {
    this.start({id: 0, title: '', skill: {}});
    this.onRoute(['skill'], ({id}) => void this.load(async current => {
      const s = id === 'new' ? {name: '', description: '', content: '', id: 0} : await this.service().getSkill(Number(id));
      if (!current()) return;
      this.set('/id', s.id); this.set('/title', s.name);
      this.set('/skill', {name: s.name, description: s.description, content: s.content}); this.keep(this.get('/skill'));
    }));
  }
  onEdit(): void { setTimeout(() => this.compare(this.get('/skill'))); }
  onBack(): void { this.navTo('skills'); }
  async onSave(): Promise<void> {
    const skill = this.get('/skill'), id = this.get('/id');
    this.set('/nameError', skill.name.trim() ? '' : 'Give the skill a name.'); this.set('/descriptionError', skill.description.trim() ? '' : 'Describe when an agent needs this skill.'); this.set('/contentError', skill.content.trim() ? '' : 'Write the instructions.');
    if (this.get('/nameError') || this.get('/descriptionError') || this.get('/contentError')) return;
    this.set('/saving', true);
    try {
      const saved = await this.service().upsertSkill(skill, id || undefined);
      this.keep(skill); this.set('/title', saved.name); this.set('/id', saved.id); this.set('/error', ''); this.outcome(`${saved.name} saved`, saved);
      if (!id) this.navTo('skill', {id: saved.id}, true);
    } catch (e) { this.report(e); } finally { this.set('/saving', false); }
  }
}
