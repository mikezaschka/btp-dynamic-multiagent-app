import type Event from 'sap/ui/base/Event';
import Base from './Base';
import { AdminError } from '../shared/service/AdminService';
import type { Skill as SkillRow } from '../shared/service/types';

const EMPTY = {name: '', description: '', content: ''};

/** @namespace agent.console.controller */
export default class Skill extends Base {
  onInit(): void {
    this.start({id: 0, title: '', notice: '', fresh: false, ready: false, skill: {...EMPTY}, stored: {...EMPTY}, users: [], errors: {}});
    this.onRoute(['skill', 'skills'], args => { if (args.id) void this.read(args.id, args['?query']?.from); else this.version++; });
  }
  private read(id: string, from?: string): Promise<void> {
    const fresh = id === 'new', source = fresh ? from : id;
    this.set('/fresh', fresh); this.set('/ready', false); this.set('/id', 0); this.set('/title', ''); this.set('/notice', ''); this.set('/errors', {}); this.set('/users', []);
    this.getView()!.getDomRef()?.scrollTo(0, 0);
    return this.load(async current => {
      const [skill, agents] = await Promise.all([source ? this.service().getSkill(Number(source)) : {...EMPTY, id: 0}, fresh ? [] : this.service().listAgents()]);
      if (!current()) return;
      if (fresh && from) { skill.name = `${skill.name}-copy`; this.set('/notice', 'A copy, not saved yet. No agent uses it.'); }
      this.set('/id', fresh ? 0 : skill.id);
      this.set('/users', agents.filter(a => a.skills.includes(skill.name)).map(({id, name, description, enabled}) => ({id, name, description, enabled})).sort((a, b) => a.name.localeCompare(b.name)));
      this.fill(skill); this.set('/ready', true);
    });
  }
  private fill({name, description, content}: Pick<SkillRow, 'name' | 'description' | 'content'>): void {
    this.set('/title', name); this.set('/stored', {name, description, content}); this.set('/skill', {name, description, content}); this.keep(this.get('/skill'));
  }
  onEdit(): void { setTimeout(() => this.compare(this.get('/skill'))); }

  private refuse(errors: Record<string, string>, text = Object.values(errors)[0]): void {
    this.set('/errors', errors); this.set('/error', text);
    const field = this.byId(Object.keys(errors)[0])?.getDomRef() as HTMLElement | null | undefined;
    field?.scrollIntoView({block: 'center'}); field?.focus({preventScroll: true});
  }
  async onSave(): Promise<void> {
    const skill = this.get('/skill'), id = this.get('/id');
    const missing = Object.fromEntries(([['name', 'Give the skill a name.'], ['description', 'Describe when an agent needs this skill.'], ['content', 'Write the instructions.']] as const).filter(([key]) => !skill[key].trim()));
    if (Object.keys(missing).length) return this.refuse(missing);
    this.set('/errors', {}); this.set('/error', ''); this.set('/saving', true);
    try {
      const saved = await this.service().upsertSkill(skill, id || undefined);
      this.outcome(`${saved.name} saved`, saved);
      this.set('/id', saved.id); this.set('/fresh', false); this.set('/notice', ''); this.fill(saved); this.component().changed.skills?.();
      if (!id) this.navTo('skill', {id: saved.id}, true);
    } catch (e) {
      this.report(e);
      const fields = e instanceof AdminError ? e.fieldErrors : {};
      if (Object.keys(fields).length) this.refuse(fields, this.get('/error'));
    } finally { this.set('/saving', false); }
  }
  onDiscard(): void {
    if (this.get('/fresh')) return this.onBack();
    this.ask({title: 'Discard changes?', message: 'The skill goes back to what is saved.', action: 'Discard', destructive: true,
      go: () => { this.set('/errors', {}); this.set('/error', ''); this.fill(this.get('/stored')); }});
  }
  onFull(): void { const app = this.component().app(); app.setProperty('/desk/full', !app.getProperty('/desk/full')); }
  onMore(event: Event): void {
    const id = this.get('/id'), name = this.get('/title'), users = this.get('/users') as {name: string}[];
    if (this.value(event) === 'copy') return this.navTo('skill', {id: 'new', '?query': {from: String(id)}});
    this.ask({title: `Delete ${name}?`, message: users.length ? `These agents lose it: ${users.map(u => u.name).join(', ')}.` : 'No agent uses it.', action: 'Delete', destructive: true, go: () => void this.remove(id, name)});
  }
  private async remove(id: number, name: string): Promise<void> {
    try {
      this.outcome(`${name} deleted`, await this.service().deleteSkill(id));
      this.component().discard(); this.component().changed.skills?.(); this.navTo('skills', {}, true);
    } catch (e) { this.report(e); }
  }
  onBack(): void { this.navTo('skills'); }
}
