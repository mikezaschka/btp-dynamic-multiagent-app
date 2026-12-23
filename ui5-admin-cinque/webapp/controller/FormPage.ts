import type Control from 'sap/ui/core/Control';
import type Context from 'sap/ui/model/Context';
import Base from './Base';
import { formField } from './formField';
import { states, type Field } from '../model/form';

/**
 * A page with a form that is made from a description. The list of fields is
 * replaced only when the type changes; afterwards its entries are changed in
 * place, so the field that is typed in keeps the focus.
 *
 * @namespace agent.console.controller
 */
export default class FormPage extends Base {
  field = (id: string, context: Context): Control => formField(id, context, () => setTimeout(() => {
    const at = context.getPath(); this.set(`${at}/error`, ''); this.set(`${at.split('/fields')[0]}/error`, ''); this.settle(at.slice(0, at.lastIndexOf('/'))); this.fieldChanged(at);
  }));
  /** Called after a field was changed, with its place in the model. */
  protected fieldChanged(_at: string): void { /* A page that shows what is typed elsewhere too. */ }
  protected setFields(path: string, fields: Field[]): void { this.set(path, fields); this.settle(path); }
  private settle(path: string): void {
    states(this.get(path)).forEach((state, i) => Object.entries(state).forEach(([key, value]) => {
      if (this.get(`${path}/${i}/${key}`) !== value) this.set(`${path}/${i}/${key}`, value);
    }));
  }
  /** Puts an error at a field; false when the form has no such field. */
  protected mark(path: string, key: string | undefined, error: string): boolean {
    const i = (this.get(path) as Field[]).findIndex(f => f.key === key);
    if (i >= 0) this.set(`${path}/${i}/error`, error);
    return i >= 0;
  }
}
