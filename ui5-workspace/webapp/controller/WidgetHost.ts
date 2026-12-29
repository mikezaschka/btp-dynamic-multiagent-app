import Controller from 'sap/ui/core/mvc/Controller';
import JSONModel from 'sap/ui/model/json/JSONModel';
import Event from 'sap/ui/base/Event';
import Control from 'sap/ui/core/Control';
import { PAGE, type Seen, type SeenBy, type WidgetView } from '../model/widgets';

/**
 * A page that shows the widgets of a dashboard (view/Widgets.fragment.xml).
 * It keeps what the reader did with each: a chart as a table, the order of the
 * rows, how many are shown. The views stand in the model under `at`.
 *
 * @namespace agent.workspace.controller
 */
export default class WidgetHost extends Controller {
  protected at = '';
  private seen: SeenBy = {};
  private make: (seen: SeenBy) => WidgetView[] = () => [];

  protected model(): JSONModel { return this.getOwnerComponent()!.getModel() as JSONModel; }

  /** `fresh`: another dashboard, of which nothing is known yet. */
  protected showWidgets(make: (seen: SeenBy) => WidgetView[], fresh: boolean): void {
    if (fresh) this.seen = {};
    this.make = make;
    this.model().setProperty(this.at, make(this.seen));
  }
  /** Only the widget it is about is written again: the others keep their charts as they are. */
  private change(event: Event, change: (seen: Seen) => Seen) {
    const path = (event.getSource() as Control).getBindingContext()!.getPath(), i = Number(path.slice(this.at.length).split('/')[1]);
    const id = this.model().getProperty(`${this.at}/${i}/id`);
    this.seen[id] = change(this.seen[id] || {});
    this.model().setProperty(`${this.at}/${i}`, this.make(this.seen)[i]);
  }
  onWidgetTable(event: Event): void { this.change(event, s => ({table: !s.table})); }
  onWidgetSort(event: Event): void { const sort = (event.getSource() as any).getSort(); this.change(event, s => ({...s, sort})); }
  onWidgetMore(event: Event): void {
    const table = (event.getSource() as Control).getBindingContext()!.getProperty('kind') === 'table';
    this.change(event, s => ({...s, shown: (s.shown || (table ? PAGE : 0)) + PAGE}));
  }
}
