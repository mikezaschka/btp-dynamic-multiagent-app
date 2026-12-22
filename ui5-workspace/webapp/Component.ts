import UIComponent from 'sap/ui/core/UIComponent';
import JSONModel from 'sap/ui/model/json/JSONModel';
import Theming from 'sap/ui/core/Theming';
import 'cinque/dist/icons/tabler';
import { registerIcons } from 'cinque/dist/icons/registry';
import { followUi5Theme } from 'cinque/dist/ui5/theme';
import { workspaceIcons } from './icons.generated';

export type Mode = 'light' | 'dark' | 'system';
const MODE_KEY = 'workspace-mode';
const LIST_KEY = 'workspace-list';

function stored(key: string): string {
  try { return localStorage.getItem(key) || ''; } catch { return ''; }
}

/**
 * The agent workspace: conversations and agents, built like the Jule example
 * of Cinque. The colours and the font come from the theme of UI5
 * (followUi5Theme); css/workspace.css adds the frame of the page.
 *
 * @namespace agent.workspace
 */
export default class Component extends UIComponent {
  static metadata = {manifest: 'json', interfaces: ['sap.ui.core.IAsyncContentCreation']};
  private scheme: MediaQueryList;

  init(): void {
    this.scheme = window.matchMedia('(prefers-color-scheme: dark)');
    // The prompt field sends with the icon named arrow-up: here it is the paper plane, as in Jule.
    registerIcons({...workspaceIcons, 'arrow-up': workspaceIcons.send});
    followUi5Theme();
    const mode = (['light', 'dark', 'system'].includes(stored(MODE_KEY)) ? stored(MODE_KEY) : 'light') as Mode;
    const list = stored(LIST_KEY);
    const model = new JSONModel({
      nav: 'chat', listOpen: list ? list === 'open' : window.innerWidth >= 1200, loading: true, mode,
      error: '', sessionExpired: false, admin: false, developer: false, principal: '', limits: {},
      conversations: [], groups: [], groupOpen: {today: true, yesterday: true, week: true, older: true}, query: '',
      canLoadMore: false, searchLoading: false,
      models: [], modelMenu: [], agentMenu: {mine: [], shared: []},
      chat: {id: '', title: '', agent_ref: '', agent_name: '', model: '', modelLabel: 'Default model', access: 'basic', advanced: false, status: 'idle'},
      greeting: {heading: '', text: 'Ask a question, explore an idea, or put an agent to work.'},
      messages: [], prompt: '', promptStatus: 'ready', working: '', sending: false, runningElsewhere: false,
      attachments: [],
      side: '', paneSize: 70, sideSize: 30, sideMin: 20, detailTab: 'steps', detail: {index: -1, steps: [], worked: '', usage: []},
      context: {known: false, used: 0, max: 0, facts: [], instructions: {visible: false, text: '', skills: []}, attachments: [], tools: [], usage: []},
      preview: {url: 'about:blank', label: 'Files and code'},
      rename: {open: false, title: '', id: ''},
      confirm: {open: false, title: '', message: '', action: 'Continue', destructive: false},
      approver: false,
      inbox: {waiting: 0, tab: 'waiting', rows: [], loaded: false, narrow: false, selected: '', missing: '', detail: null, draft: {note: '', answer: '', noteError: '', answerError: ''}, sending: '', error: '', formError: '', expired: false},
      scope: 'mine', agentQuery: '', counts: {mine: 0, shared: 0, skills: 0}, agentCards: [], skillRows: [],
      skill: {open: false, name: '', description: '', content: ''},
      editor: null, editable: false, dirty: false, saving: false, selectedRef: '',
      skillChoices: [], consultChoices: [], toolChoices: []
    });
    model.setSizeLimit(2000);
    // The model is there before the root view and its controller are made.
    this.setModel(model);
    super.init();
    this.applyMode(mode);
    this.scheme.addEventListener('change', () => this.applyMode(model.getProperty('/mode') as Mode));
  }

  /** Light, dark, or what the system says: the theme of UI5 and the frame of the page follow together. */
  applyMode(mode: Mode): void {
    const dark = mode === 'dark' || (mode === 'system' && this.scheme.matches);
    document.documentElement.dataset.wsMode = dark ? 'dark' : 'light';
    Theming.setTheme(dark ? 'sap_horizon_dark' : 'sap_horizon');
    try { localStorage.setItem(MODE_KEY, mode); } catch { /* A private window keeps nothing. */ }
  }

  rememberList(open: boolean): void {
    try { localStorage.setItem(LIST_KEY, open ? 'open' : 'closed'); } catch { /* As above. */ }
  }
}
