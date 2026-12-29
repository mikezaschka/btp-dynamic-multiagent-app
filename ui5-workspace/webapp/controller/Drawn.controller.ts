import { ApiError, request } from '../service/Api';
import WidgetHost from './WidgetHost';
import { drawnViews } from '../model/widgets';

const NOTHING = {file: '', title: '', description: '', widgets: [], loading: false, error: ''};
export interface Hooks { close: () => void; save: (file: string, title: string) => void }

/**
 * A dashboard an agent drew in an answer, beside the conversation. This
 * controller holds the part of the model under /drawn.
 *
 * @namespace agent.workspace.controller
 */
export default class Drawn extends WidgetHost {
  protected at = '/drawn/widgets';
  private hooks: Hooks;
  private file = '';

  start(hooks: Hooks): void { this.hooks = hooks; }

  async open(file: string): Promise<void> {
    this.file = file;
    this.model().setProperty('/drawn', {...NOTHING, file, loading: true});
    try {
      const {dashboard} = await request(`/chat/api/files/${encodeURIComponent(file)}/preview`);
      if (file !== this.file) return;
      this.model().setProperty('/drawn', {...NOTHING, file, title: dashboard.title || '', description: dashboard.description || ''});
      this.showWidgets(seen => drawnViews(dashboard, seen), true);
    } catch (e) {
      if (file !== this.file) return;
      this.model().setProperty('/drawn/loading', false);
      this.model().setProperty('/drawn/error', e instanceof ApiError && e.status < 500 ? e.message : 'The dashboard could not be loaded.');
    }
  }
  leave(): void { this.file = ''; this.model().setProperty('/drawn', {...NOTHING}); }

  onSave(): void { this.hooks.save(this.file, this.model().getProperty('/drawn/title')); }
  onClose(): void { this.hooks.close(); }
}
