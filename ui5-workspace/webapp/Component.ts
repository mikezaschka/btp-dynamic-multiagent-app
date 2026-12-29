import UIComponent from 'sap/ui/core/UIComponent';
import JSONModel from 'sap/ui/model/json/JSONModel';
import '@cinque/ui/dist/icons/tabler';
import { registerIcons } from '@cinque/ui/dist/icons/registry';
import { workspaceIcons } from './icons.generated';
import { weekdays } from './model/routines';
import { applyTheme, keptChoice, onSystemChange, type Choice, type Look, type Mode } from './theme/looks';

const LIST_KEY = 'workspace-list';

function stored(key: string): string {
  try { return localStorage.getItem(key) || ''; } catch { return ''; }
}

/**
 * The agent workspace: conversations and agents, built like the Jule example
 * of Cinque. The colours and the font come from the theme that is chosen
 * (theme/looks.ts, shared with the console); css/workspace.css adds the
 * frame of the page.
 *
 * @namespace agent.workspace
 */
export default class Component extends UIComponent {
  static metadata = {manifest: 'json', interfaces: ['sap.ui.core.IAsyncContentCreation']};

  init(): void {
    // The prompt field sends with the icon named arrow-up: here it is the paper plane, as in Jule.
    registerIcons({...workspaceIcons, 'arrow-up': workspaceIcons.send});
    const choice = keptChoice();
    const list = stored(LIST_KEY);
    const model = new JSONModel({
      nav: 'chat', listOpen: list ? list === 'open' : window.innerWidth >= 1200, loading: true, ...choice,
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
      memoryOn: false,
      memory: {enabled: true, some: false, scopes: [], loaded: false, error: '', expired: false, missing: false, switching: false, note: {open: false}, ask: {open: false, title: '', text: '', label: ''}},
      channelsOn: false,
      channels: {rows: [], count: 0, notice: '', unread: 0, loaded: false, listError: '', expired: false, narrow: false, selected: '', missing: false, open: false, opening: false, error: '',
        head: {name: '', people: '', agents: '', noAgents: false, owner: false, mentions: []}, messages: [], earlier: false, loadingEarlier: false, queue: [], confirms: [],
        prompt: '', sending: false, attach: '', attachments: [], create: {open: false, name: '', error: '', busy: false}, people: {open: false}, ask: {open: false, title: '', text: '', label: ''}},
      routinesOn: false,
      routines: {rows: [], count: '', full: false, loaded: false, error: '', expired: false, weekdays, form: {open: false}, ask: {open: false, title: '', text: '', label: ''}},
      dashboardsOn: false,
      dashboards: {rows: [], count: '', loaded: false, error: '', expired: false, selected: '', page: {widgets: []}, ask: {open: false, title: '', text: '', label: ''}},
      dashboardForm: {open: false, rows: [], agents: [], ask: false},
      drawn: {file: '', title: '', description: '', widgets: [], loading: false, error: ''},
      connectorsOn: false,
      connectors: {rows: [], count: '', loaded: false, error: '', expired: false, ask: {open: false, title: '', text: ''}},
      scope: 'mine', agentQuery: '', counts: {mine: 0, shared: 0, skills: 0}, agentCards: [], skillRows: [],
      skill: {open: false, name: '', description: ''},
      skills: {form: {open: false}, ask: {open: false, title: '', text: '', label: ''}},
      editor: null, editable: false, dirty: false, saving: false, selectedRef: '',
      skillChoices: [], consultChoices: []
    });
    model.setSizeLimit(2000);
    // The model is there before the root view and its controller are made.
    this.setModel(model);
    super.init();
    this.applyChoice(choice);
    onSystemChange(() => this.applyChoice(this.choice()));
  }

  private choice(): Choice { const model = this.getModel() as JSONModel; return {look: model.getProperty('/look') as Look, mode: model.getProperty('/mode') as Mode}; }
  private applyChoice(choice: Choice): void { const model = this.getModel() as JSONModel; model.setProperty('/look', choice.look); model.setProperty('/mode', choice.mode); applyTheme(choice); }
  setLook(look: Look): void { this.applyChoice({...this.choice(), look}); }
  setMode(mode: Mode): void { this.applyChoice({...this.choice(), mode}); }

  rememberList(open: boolean): void {
    try { localStorage.setItem(LIST_KEY, open ? 'open' : 'closed'); } catch { /* A private window keeps nothing. */ }
  }
}
