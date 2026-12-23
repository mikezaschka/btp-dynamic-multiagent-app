import type Event from 'sap/ui/base/Event';
import type Control from 'sap/ui/core/Control';
import type { Question } from '../Component';
import type { Text } from '../model/openings';

/** What a dialog of a page needs from the page. */
export interface Host {
  get: (path: string) => any; set: (path: string, value: any) => void; refresh: () => void; text: Text; ask: (question: Question) => void;
}

/**
 * A dialog of the service page that works on a copy and hands it back. Its
 * handlers are bound to it, so that a view can name them (`.entity.onApply`).
 */
export default abstract class Part {
  private baseline = '';
  constructor(protected readonly host: Host, protected readonly at: string) {}

  /** What the dialog holds, to be compared. */
  protected abstract now(): unknown;
  /** What is asked before changes are dropped. */
  protected abstract readonly leaving: string;

  protected get(path: string): any { return this.host.get(this.at + path); }
  protected set(path: string, value: any): void { this.host.set(this.at + path, value); }
  protected begin(): void { this.baseline = JSON.stringify(this.now()); this.set('/open', true); }
  protected get touched(): boolean { return JSON.stringify(this.now()) !== this.baseline; }
  protected row(event: Event): any { return (event.getSource() as Control).getBindingContext()!.getObject(); }
  protected end(): void { this.set('/open', false); }

  /** Cancel, Escape and the cross: what was changed is asked about, and stays when the answer is no. */
  onClose = (): void => {
    this.end();
    if (this.touched) this.host.ask({title: this.host.text('odataUnsavedTitle'), message: this.leaving, action: this.host.text('odataDiscard'), destructive: true, go: () => undefined, stay: () => this.set('/open', true)});
  };
}
