import Controller from 'sap/ui/core/mvc/Controller';
import JSONModel from 'sap/ui/model/json/JSONModel';
import UIComponent from 'sap/ui/core/UIComponent';
import type Event from 'sap/ui/base/Event';
import type Control from 'sap/ui/core/Control';
import type ResourceModel from 'sap/ui/model/resource/ResourceModel';
import type ResourceBundle from 'sap/base/i18n/ResourceBundle';
import { toast } from '@cinque/ui/dist/toast';
import { AdminError } from '../shared/service/AdminService';
import type AdminService from '../shared/service/AdminService';
import type { ReloadOutcome } from '../shared/service/types';
import type Component from '../Component';
import type { Question } from '../Component';

/**
 * What every page needs: its own unnamed model, the admin API, one way to
 * report a failure and one way to ask.
 *
 * @namespace agent.console.controller
 */
export default class Base extends Controller {
  /** Counts the loads of a page: an answer that is no longer wanted is dropped. */
  protected version = 0;
  /** The next load is the one of a page that was just opened. */
  private entering = false;
  private saved = '';

  protected start(data: object): void {
    const model = new JSONModel({loading: true, saving: false, error: '', ...data});
    model.setSizeLimit(5000);
    this.getView()!.setModel(model);
  }
  protected component(): Component { return this.getOwnerComponent() as Component; }
  protected service(): AdminService { return this.component().service; }
  protected model(): JSONModel { return this.getView()!.getModel() as JSONModel; }
  protected get(path: string): any { return this.model().getProperty(path); }
  protected set(path: string, value: any): void { this.model().setProperty(path, value); }
  protected row(event: Event): any { return (event.getSource() as Control).getBindingContext()?.getObject(); }
  protected path(event: Event): string { return (event.getSource() as Control).getBindingContext()?.getPath() || ''; }
  protected index(event: Event): number { return Number(this.path(event).split('/').at(-1)); }
  protected value(event: Event): string { return String((event.getSource() as any).getValue()); }
  protected router() { return (this.getOwnerComponent() as UIComponent).getRouter(); }
  protected navTo(name: string, args = {}, replace = false): void { this.router().navTo(name, args, replace); }
  protected ask(question: Question): void { this.component().ask(question); }

  /** A text of the existing admin: the wording is shared as the rules are. */
  protected text = (key: string, args?: (string | number)[]): string =>
    ((this.component().getModel('i18n') as ResourceModel).getResourceBundle() as ResourceBundle).getText(key, args) || key;

  /** Calls `load` whenever one of the routes leads here. */
  protected onRoute(names: string[], load: (args: any, name: string) => void): void {
    for (const name of names) {
      this.router().getRoute(name)!.attachPatternMatched((event: Event) => {
        this.set('/error', ''); this.component().app().setProperty('/dirty', false);
        this.entering = true; load(event.getParameter('arguments' as never), name);
      });
    }
  }

  /** Runs a load: the newest one wins, a failure is shown on the page. */
  protected async load(work: (current: () => boolean) => Promise<void>, quiet = false): Promise<void> {
    const version = ++this.version, current = () => version === this.version;
    // Old rows would move under the pointer when the answer arrives: a page that is opened shows none.
    if (!quiet || this.entering) this.set('/loading', true);
    this.entering = false;
    try { await work(current); if (current()) this.set('/error', ''); } catch (e) { if (current()) this.report(e); }
    finally { if (current()) this.set('/loading', false); }
  }

  protected report(error: unknown): void {
    const status = error instanceof AdminError ? error.status : 0;
    if (status === 401) this.component().app().setProperty('/expired', true);
    else if (status === 403 && !(error as AdminError).detail.includes('Cross')) this.component().app().setProperty('/denied', true);
    this.set('/error', this.message(error));
  }
  protected message(error: unknown): string {
    if (!(error instanceof AdminError)) return 'The server could not be reached. Nothing was changed as far as this page knows; look again before you repeat it.';
    const fields = Object.entries(error.fieldErrors).map(([field, text]) => `${field}: ${text}`);
    return fields.join('\n') || error.detail || `Request failed (${error.status}).`;
  }

  /** What a save says: stored and active, or stored only. */
  protected outcome(what: string, answer: ReloadOutcome): void {
    if (answer.reload_failed) toast.warning(`${what}, but not active yet`, {description: 'The running agents could not be rebuilt. Press Reload in Settings.', duration: 0});
    else toast.success(answer.reloaded ? `${what} and active.` : `${what}.`);
  }
  protected done(text: string): void { toast.success(text); }

  /** The state `isDirty` compares with. */
  protected keep(state: unknown): void { this.saved = JSON.stringify(state); this.component().app().setProperty('/dirty', false); }
  protected compare(state: unknown): void { this.component().app().setProperty('/dirty', JSON.stringify(state) !== this.saved); }

  /** The SAPUI5 administration: through the approuter, or its own development server. */
  protected openEditor(at: string): void {
    const local = ['localhost', '127.0.0.1'].includes(location.hostname);
    window.open(local ? `http://${location.hostname}:8080/index.html${at}` : `/ui5admin/${at}`, '_blank', 'noopener');
  }

  onDismissError(): void { this.set('/error', ''); }
}
