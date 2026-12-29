/**
 * The icons of SAP for the themes of SAP Fiori, by the name the views and Cinque use.
 * A view keeps one name for all looks; without an entry here the icon of
 * Cinque or Tabler is drawn.
 */
const names: Record<string, string> = {
  // The applications.
  'alert-circle': 'message-error', 'arrow-down': 'arrow-bottom', 'arrow-left': 'nav-back', 'arrow-up': 'arrow-top', 'arrows-split': 'split', bell: 'bell',
  'book-2': 'course-book', 'circle-check': 'message-success', clock: 'pending', code: 'source-code', 'copy-plus': 'duplicate', database: 'database',
  'arrows-maximize': 'full-screen', 'arrows-minimize': 'exit-full-screen', 'device-desktop': 'sys-monitor', dots: 'overflow', download: 'download', 'external-link': 'action', 'help-circle': 'sys-help', history: 'history', home: 'home',
  'info-circle': 'message-information', lock: 'locked', 'message-circle': 'discussion', moon: 'dark-mode', pencil: 'edit', 'plug-connected': 'connected', 'player-play': 'media-play', plus: 'add',
  refresh: 'refresh', repeat: 'synchronize', 'user-check': 'employee-approvals', 'arrow-right': 'navigation-right-arrow', robot: 'ai', search: 'search', settings: 'action-settings', 'shield-check': 'shield', sitemap: 'process', sun: 'light-mode', tool: 'wrench',
  transform: 'switch-views', trash: 'delete', upload: 'upload', user: 'employee', world: 'world',
  'adjustments-horizontal': 'customize', 'arrows-exchange': 'synchronize', 'chart-histogram': 'business-objects-experience', 'coin-euro': 'money-bills', 'database-search': 'sys-find',
  key: 'key', palette: 'palette', 'topology-star-3': 'overview-chart',
  // The workspace: conversations, what an answer is made of, files.
  at: 'discussion', bolt: 'activity-2', brain: 'lightbulb', 'chart-bar': 'bar-chart', cpu: 'it-system', 'file-code': 'source-code', 'file-spreadsheet': 'excel-attachment', 'file-text': 'document-text', inbox: 'inbox',
  'layout-dashboard': 'business-objects-experience', 'layout-sidebar': 'screen-split-one', 'list-details': 'detail-view', 'message-plus': 'create', messages: 'discussion-2', 'messages-filled': 'discussion-2', paperclip: 'attachment',
  photo: 'picture', 'player-stop': 'stop', send: 'paper-plane', share: 'share-2', 'source-code': 'source-code', sparkles: 'ai', 'user-circle': 'customer', table: 'table-view',
  // What Cinque draws inside its elements.
  calendar: 'appointment-2', check: 'accept', 'chevron-down': 'slim-arrow-down', 'chevron-left': 'slim-arrow-left', 'chevron-right': 'slim-arrow-right', 'chevron-up': 'slim-arrow-up',
  copy: 'copy', external: 'action', eye: 'show', 'eye-off': 'hide', filter: 'filter', 'filter-2': 'filter', grip: 'vertical-grip', menu: 'menu2', minus: 'less', panel: 'menu2',
  'search-glass': 'search', selector: 'slim-arrow-down', 'status-error': 'message-error', 'status-info': 'message-information', 'status-success': 'message-success',
  'status-warning': 'message-warning', stop: 'stop', terminal: 'command-line-interfaces', x: 'decline'
};

export const sapIcons: Record<string, string> = Object.fromEntries(Object.entries(names).map(([name, sap]) => [name, `sap-icon://${sap}`]));
