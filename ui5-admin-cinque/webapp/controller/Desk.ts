import type Event from 'sap/ui/base/Event';
import Base from './Base';

/** Under this width of the place the list and what is open stand one after the other. */
const SIDE_BY_SIDE = 800;

/**
 * A list, and beside it the entry that is open, in a view of its own. Both
 * addresses lead here, so the list stays as it is while entries are opened.
 *
 * @namespace agent.console.controller
 */
export default abstract class Desk extends Base {
  /** True while an address of this place is open. */
  private here = false;
  private room?: ResizeObserver;

  /** Reads the list; `quiet` without the placeholder in its place. */
  protected abstract read(quiet?: boolean): Promise<void>;

  protected desk(list: string, entry: string): void {
    const app = this.component().app();
    this.onRoute([list, entry], args => {
      const open = String(args.id || ''), inside = this.here; this.here = true;
      app.setProperty('/desk/open', open);
      if (!open || !inside) app.setProperty('/desk/full', false);
      // Read when the reader comes from somewhere else: moving from entry to entry leaves the list alone.
      if (!inside) void this.read();
    });
    this.router().attachRouteMatched((event: Event) => { if (![list, entry].includes(event.getParameter('name' as never))) this.here = false; });
    this.component().changed[list] = () => void this.read(true);
  }
  /** How wide the reader made the list is kept in this browser. */
  onResize(): void {
    try { localStorage.setItem('console-columns', String(this.component().app().getProperty('/desk/sizes'))); } catch { /* A private window keeps nothing. */ }
  }
  onAfterRendering(): void {
    const place = this.byId('columns')!.getDomRef()!;
    const measure = () => { if (place.clientWidth) this.component().app().setProperty('/desk/wide', place.clientWidth >= SIDE_BY_SIDE); };
    this.room?.disconnect(); this.room = new ResizeObserver(measure); this.room.observe(place); measure();
  }
  onExit(): void { this.room?.disconnect(); }
}
