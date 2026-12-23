import UIComponent from 'sap/ui/core/UIComponent';
import JSONModel from 'sap/ui/model/json/JSONModel';
import '@cinque/ui/dist/icons/tabler';
import { registerIcons } from '@cinque/ui/dist/icons/registry';
import { consoleIcons } from './icons.generated';
import { applyTheme, choiceFor, keptChoice, onSystemChange, themeOf, type Choice, type Look, type Mode } from './theme/looks';
import AdminService from './shared/service/AdminService';
import type Router from './Router';

export interface Question { title: string; message: string; action: string; destructive?: boolean; go: () => void; stay?: () => void }

/**
 * The agent console: administration of agents, skills, workflows and runs,
 * made of Cinque components on the unchanged /admin/api.
 *
 * @namespace agent.console
 */
export default class Component extends UIComponent {
  static metadata = {manifest: 'json', interfaces: ['sap.ui.core.IAsyncContentCreation']};
  readonly service = new AdminService();
  private go?: () => void;
  private stay?: () => void;
  /** Set by the root view: opens the settings, and closes them. */
  openSettings: (tab?: string) => void = () => undefined;
  closeSettings: () => void = () => undefined;
  /** Set there too: saves what is still open in the settings. */
  flushSettings: () => Promise<void> = () => Promise.resolve();

  /** Set by each list under the name of its route: reads it again after an entry was saved or deleted. */
  readonly changed: Record<string, () => void> = {};

  /** A service read from a file, for the page of a new one. */
  draft?: unknown;

  init(): void {
    registerIcons(consoleIcons);
    const choice = keptChoice();
    let folded = false;
    let sizes = ''; try { sizes = localStorage.getItem('console-columns') || ''; } catch { /* A private window keeps nothing. */ }
    try { folded = localStorage.getItem('console-folded') === 'true'; } catch { /* As above. */ }
    this.setModel(new JSONModel({
      route: '', ...choice, theme: themeOf(choice), principal: '', navOpen: false, folded, dirty: false, desk: {open: '', wide: true, full: false, sizes}, settings: {open: false, dirty: false, save: {state: 'idle', time: ''}}, expired: false, denied: false, narrow: false, phone: false,
      ask: {open: false, title: '', message: '', action: '', destructive: false},
      tour: {open: false, step: 0},
      bell: {items: [], unread: 0, open: false}
    }), 'app');
    super.init();
    this.applyChoice(choice);
    const phone = window.matchMedia('(max-width: 599px)'), fits = () => this.app().setProperty('/phone', phone.matches);
    phone.addEventListener('change', fits); fits();
    onSystemChange(() => this.applyChoice(this.choice()));
    const router = this.getRouter() as unknown as Router;
    router.hold = next => {
      if (!this.unsaved()) return false;
      const go = () => { this.discard(); router.getHashChanger().setHash(next); };
      const ask = () => this.ask({title: 'Discard changes?', message: 'What you changed on this page is not saved.', action: 'Discard', destructive: true, go});
      // The settings save by themselves: only what they could not save is worth a question.
      if (this.app().getProperty('/settings/dirty')) void this.flushSettings().then(() => this.unsaved() ? ask() : go()); else ask();
      return true;
    };
    // An address nobody knows opens the first page instead of nothing.
    router.attachBypassed(() => router.navTo('home', {}, undefined, true));
    router.leave = () => { if (this.app().getProperty('/ask/open')) this.answer(false); this.closeSettings(); };
    router.settings = tab => this.openSettings(tab);
    window.addEventListener('beforeunload', event => { if (this.unsaved()) { event.preventDefault(); event.returnValue = ''; } });
  }

  app(): JSONModel { return this.getModel('app') as JSONModel; }

  /** The page and the settings over it each say for themselves what is not saved. */
  unsaved(): boolean { return !!(this.app().getProperty('/dirty') || this.app().getProperty('/settings/dirty')); }
  discard(): void { this.app().setProperty('/dirty', false); this.app().setProperty('/settings/dirty', false); }

  /** One question at a time, in the dialog of the root view. */
  ask({go, stay, ...question}: Question): void { this.go = go; this.stay = stay; this.app().setProperty('/ask', {destructive: false, ...question, open: true}); }
  answer(yes: boolean): void {
    const {go, stay} = this; this.go = this.stay = undefined; this.app().setProperty('/ask/open', false);
    if (yes) go?.(); else stay?.();
  }

  private choice(): Choice { return {look: this.app().getProperty('/look') as Look, mode: this.app().getProperty('/mode') as Mode}; }
  private applyChoice(choice: Choice): void { const app = this.app(); app.setProperty('/look', choice.look); app.setProperty('/mode', choice.mode); app.setProperty('/theme', applyTheme(choice)); }
  setLook(look: Look): void { this.applyChoice({...this.choice(), look}); }
  setMode(mode: Mode): void { this.applyChoice({...this.choice(), mode}); }
  /** One theme by its name: SAP names the light and the dark one of a family. */
  setTheme(theme: string): void { this.applyChoice(choiceFor(theme, this.choice())); }
}
