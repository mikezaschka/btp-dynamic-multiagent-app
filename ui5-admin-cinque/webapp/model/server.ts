/**
 * The tool entries of an agent (MCP servers and built-ins) as described forms.
 * Which fields a type has is said here; what is sent is made and checked by the
 * shared rules (oauthConfig.cleanOAuth, validators), as in the existing admin.
 */
import oauthConfig from '../shared/model/oauthConfig';
import validators from '../shared/model/validators';
import { authModesFor, AUTH_MODE_TEXT_KEYS, BUILTINS, findBuiltin } from '../shared/model/builtins';
import { isRemoteUrl } from '../shared/model/remoteUrl';
import bitbucketEntry from '../shared/model/bitbucketEntry';
import gitEntry from '../shared/model/gitEntry';
import odataEntry from '../shared/model/odataEntry';
import type { AuthMode, McpServer, OAuthClient } from '../shared/service/types';
import { valuesOf, type Field, type Option } from './form';

type Text = (key: string, args?: (string | number)[]) => string;
export interface Lists { services: Option[]; queries: Option[]; servers: Option[] }
export const REMOTE = 'remote';

export const typeOptions = (text: Text): Option[] => [
  {key: REMOTE, text: 'Remote MCP server', description: 'A server with an address of its own'},
  ...BUILTINS.map(b => ({key: b.url, text: text(b.titleKey), description: text(b.descriptionKey)}))
];
export const typeOf = (url: string): string => findBuiltin(url)?.url || REMOTE;
export const defaultMode = (type: string): AuthMode => findBuiltin(type)?.defaultAuthMode || 'jwt';
export const modeOptions = (type: string, text: Text): Option[] => authModesFor(type === REMOTE ? 'https://' : type).map(m => ({key: m, text: text(AUTH_MODE_TEXT_KEYS[m])}));

const json = (value: unknown) => value && typeof value === 'object' && Object.keys(value).length ? JSON.stringify(value, null, 2) : '';
const list = (value: unknown) => Array.isArray(value) ? value.join(', ') : '';

/** The fields of a type and sign-in mode, filled from what is stored. */
export function fieldsFor(type: string, mode: AuthMode, stored: Record<string, any>, lists: Lists, text: Text, fresh = false): Field[] {
  const o = stored || {};
  const t = (key: string, label: string, more: Partial<Field> = {}): Field => ({key, label, type: 'text', value: String(o[key] ?? ''), ...more});
  const s = (key: string, label: string, hint = '', more: Partial<Field> = {}): Field => ({key, label, type: 'switch', value: o[key] === true, hint, ...more});
  const destination = t('destination', text('destinationName'), {required: true, hint: 'The BTP destination that holds the address and the credential.'});
  const lookback = t('lookback', text('lookback'), {hint: text('lookbackHint')});
  const asUser = {...s('user_context', text('userContext'), text('userContextHint')), value: fresh && o.user_context === undefined ? oauthConfig.defaultUserContext(mode, type === REMOTE ? 'https://' : type) : o.user_context === true};
  const send = s('allow_send', text('allowSend'), text(type === 'builtin:slack' ? 'allowSlackPostHint' : type === 'builtin:teams' ? 'allowPostHint' : type === 'builtin:smtp' ? 'allowSmtpSendHint' : 'allowSendHint'));
  const theme: Field = {key: 'theme', label: text('mailThemeLabel'), type: 'code', value: json(o.theme), placeholder: text('mailThemePlaceholder')};
  const client = (app: boolean): Field[] => [
    t('client_id', 'Client ID', {required: true}),
    {key: 'client_secret', label: 'Client secret', type: 'secret', value: '', hint: o.has_client_secret ? 'A secret is stored. Leave this empty to keep it.' : ''},
    t('uaa_url', 'Sign-in server (UAA URL)', {hint: 'Or name the endpoints below.'}),
    ...(app ? [] : [t('authorize_url', 'Authorize URL')]), t('token_url', 'Token URL'), t('scope', text('oauthScope'))];
  const pins: Record<string, Field[]> = {
    'builtin:teams': [t('team', 'Team ID', {required: true, hint: 'The one team this agent may read.'}), t('channels', 'Channels', {hint: 'Names or IDs, separated by commas. Empty means every channel of the team.'}), lookback],
    'builtin:outlook': [lookback, t('recipients', text('recipientsLabel'), {placeholder: text('recipientsPlaceholder')})],
    'builtin:gmail': [], 'builtin:slack': [t('channels', 'Channels', {hint: 'Separated by commas. Empty means every channel the bot is in.'}), lookback]
  };
  const mailbox = t('mailbox', text('mailbox'), {hint: text('mailboxHint')});

  switch (type) {
    case 'builtin:odata': return [
      {key: 'services', label: text('odataEntryServices'), type: 'multi', value: (o.services || []).join(','), options: known(lists.services, o.services), required: true, placeholder: text('odataEntryServicesPlaceholder')},
      s('allow_write', text('odataEntryAllowWrite'), `${text('odataEntryAllowWriteHint')}. Opens every write operation the catalogue enables for them, also later. Every write is audited.`)];
    case 'builtin:ina': return [{key: 'queries', label: text('inaEntryQueries'), type: 'multi', value: (o.queries || []).join(','), options: known(lists.queries, o.queries), required: true, placeholder: text('inaEntryQueriesPlaceholder')}];
    case 'builtin:hana': return [
      {key: 'systems', label: text('hanaSystems'), type: 'code', rows: 3, required: true, value: (o.systems || []).map((x: any) => `${x.name} ${x.destination}`).join('\n'), placeholder: 'systemdb HANA_SYSTEMDB', hint: `One per line: a name and its destination. ${text('hanaSystemsHint')}`},
      s('allow_select', text('hanaAllowSelect'), text('hanaAllowSelectHint')),
      s('allow_select_all', text('hanaAllowSelectAll'), text('hanaAllowSelectAllHint'), {needs: 'allow_select'})];
    case 'builtin:bitbucket': return [destination,
      t('workspace', text('bitbucketWorkspaceLabel'), {required: true, hint: text('bitbucketWorkspaceHint')}),
      {...t('repositories', text('bitbucketRepositoriesLabel'), {hint: text('bitbucketRepositoriesHint')}), value: list(o.repositories)},
      t('branch', text('bitbucketBranchLabel'), {placeholder: 'main'}),
      s('allow_comment', text('bitbucketAllowCommentLabel'), text('bitbucketAllowCommentHint')),
      s('allow_approve', text('bitbucketAllowApproveLabel'), text('bitbucketAllowApproveHint'), {needs: 'allow_comment'}),
      {...s('require_green_builds', text('bitbucketGreenBuildsLabel'), text('bitbucketGreenBuildsHint')), value: o.require_green_builds !== false}];
    case 'builtin:git': return [{...destination, hint: text('gitDestinationHint')},
      {key: 'provider', label: text('gitProviderLabel'), type: 'select', value: o.provider || 'github', required: true, options: [{key: 'github', text: 'GitHub'}, {key: 'bitbucket', text: 'Bitbucket Cloud'}, {key: 'gitlab', text: 'GitLab'}]},
      {...t('repositories', text('gitRepositoriesLabel'), {required: true, hint: text('gitRepositoriesHint')}), value: list(o.repositories)},
      t('base_branch', text('gitBaseBranchLabel'), {placeholder: 'main'}), t('branch_prefix', text('gitBranchPrefixLabel'), {placeholder: 'agent/'}),
      s('allow_push', text('gitAllowPushHint')), s('allow_pull_request', text('gitAllowPullRequestHint'))];
    case 'builtin:reconcile': return [
      {key: 'arc1_server', label: 'ARC-1 server', type: 'select', value: o.arc1_server || '', options: known(lists.servers, o.arc1_server ? [o.arc1_server] : []), hint: 'The ARC-1 entry of this agent the source rows are read through.'},
      t('target', text('reconcileTargetLabel'), {hint: text('reconcileTargetHint')}),
      t('batch_size', text('reconcileBatchSizeLabel'), {placeholder: '200', hint: text('reconcileBatchSizeHint')}),
      t('mismatch_cap', text('reconcileMismatchCapLabel'), {placeholder: '50000', hint: text('reconcileMismatchCapHint')})];
    case 'builtin:sharepoint': return [...(mode === 'destination' ? [destination] : client(true)),
      t('site', 'Site', {required: true, placeholder: 'tenant.sharepoint.com:/sites/name'}), t('library', 'Document library', {required: true}),
      t('path', 'Workbook', {hint: 'The path of one .xlsx file below the library. Needs views.'}),
      {key: 'views', label: 'Views (JSON)', type: 'code', rows: 6, value: json(o.views), hint: 'What may be read from the workbook, by name.'},
      t('upload_folder', 'Upload folder', {hint: 'A folder of the library new workbooks may be stored in.'}),
      s('allow_upload', 'Allow upload', 'The agent may store files in the upload folder.'),
      t('documents_folder', 'Documents folder', {needs: 'allow_upload', hint: 'Where stored PDFs go instead of the upload folder.'}),
      {key: 'register', label: 'Register (JSON)', type: 'code', rows: 6, value: json(o.register), needs: 'allow_upload', hint: 'One shared workbook the agent keeps up to date.'}];
    case 'builtin:ariba': return [destination,
      {...t('event_types', text('aribaEventTypesLabel'), {hint: text('aribaEventTypesHint')}), value: list(o.event_types)},
      {...t('event_statuses', text('aribaEventStatusesLabel'), {hint: text('aribaEventStatusesHint')}), value: list(o.event_statuses)}];
    case 'builtin:confluence': return [destination, t('spaces', 'Spaces', {hint: 'Space keys, separated by commas. Empty means every space the account can see.'}), t('api_base', 'API path', {placeholder: '/wiki/rest/api'})];
    case 'builtin:jira': return [destination, t('project', 'Project', {required: true, hint: 'The one project the agent reads.'}), t('status', 'Status'), t('labels', 'Labels', {hint: 'Separated by commas. An issue must have all of them.'}), lookback,
      t('api_base', 'API path', {placeholder: '/rest/api/2'}), s('allow_comment', text('allowComment'), text('allowCommentHint'))];
  }
  if (mode === 'none') return type === 'builtin:sapnotes' ? [t('min_score', 'Lowest CVSS score', {placeholder: '9.0'}), lookback] : [];
  if (mode === 'destination') {
    const user = oauthConfig.supportsUserContext(type === REMOTE ? 'https://' : type) ? [asUser] : [];
    if (type === REMOTE) return [{...destination, hint: text('destinationMcpHint')}, ...user];
    const extra: Record<string, Field[]> = {
      'builtin:gmail': [mailbox], 'builtin:outlook': [mailbox, ...pins['builtin:outlook'], send, theme], 'builtin:teams': [...pins['builtin:teams'], {...send, needs: 'user_context'}],
      'builtin:slack': [...pins['builtin:slack'], send], 'builtin:sapnotes': [t('min_score', 'Lowest CVSS score', {placeholder: '9.0'}), lookback],
      'builtin:smtp': [t('recipients', text('recipientsLabel'), {required: true, placeholder: text('recipientsPlaceholder')}), t('from', 'Sender address'), send, theme]
    };
    return [destination, ...user, ...(extra[type] || [])];
  }
  if (mode === 'app_only') return [...client(true), mailbox, ...(pins[type] || []), ...(type === 'builtin:teams' ? [] : [send]), ...(type === 'builtin:outlook' ? [theme] : [])];
  if (mode === 'oauth2') return [
    ...(type === REMOTE ? [s('dcr', text('oauthDcr'), text('oauthDcrHint'))] : []),
    ...client(false).map(f => f.key === 'scope' ? f : {...f, unless: 'dcr'}),
    ...(pins[type] || []), ...(oauthConfig.keepsAllowSend(type, 'oauth2') ? [send] : []), ...(type === 'builtin:outlook' ? [theme] : [])];
  return [];
}
/** The names on offer, and those that are stored but no longer there: they must be seen to be removed. */
function known(options: Option[], stored: string[] = []): Option[] {
  return [...options, ...stored.filter(n => !options.some(x => x.key === n)).map(n => ({key: n, text: `${n} (not found)`}))];
}

export type Built = {entry?: McpServer; error?: string; field?: string};
/** The entry as it is sent, or why it cannot be. */
export function build(type: string, address: string, mode: AuthMode, fields: Field[], stored: Record<string, any>): Built {
  const url = type === REMOTE ? address.trim() : type;
  const urlError = validators.validateServerUrl(url, mode);
  if (urlError) return {error: urlError, field: 'url'};
  const raw = valuesOf(fields);
  for (const [key, parse] of [['theme', oauthConfig.parseMailTheme], ['views', oauthConfig.parseViews], ['register', oauthConfig.parseRegister]] as const) {
    if (typeof raw[key] !== 'string') continue;
    const parsed = parse(raw[key]) as any;
    if (parsed.error) return {error: parsed.error, field: key};
    if (parsed[key]) raw[key] = parsed[key]; else delete raw[key];
  }
  const names = (value: string) => value.split(',').filter(Boolean);
  if (type === 'builtin:odata') raw.services = names(raw.services);
  if (type === 'builtin:ina') raw.queries = names(raw.queries);
  if (type === 'builtin:bitbucket') raw.repositories = bitbucketEntry.parseRepositories(raw.repositories);
  if (type === 'builtin:git') raw.repositories = gitEntry.parseRepositories(raw.repositories);
  if (type === 'builtin:ariba') for (const key of ['event_types', 'event_statuses']) raw[key] = oauthConfig.parseEventPins(raw[key]);
  if (type === 'builtin:hana') {
    const lines = String(raw.systems).split('\n').map(l => l.trim()).filter(Boolean).map(l => l.split(/\s+/));
    const wrong = lines.findIndex(l => l.length !== 2);
    if (wrong >= 0) return {error: `Line ${wrong + 1} needs a name and a destination.`, field: 'systems'};
    raw.systems = lines.map(([name, destination]) => ({name, destination}));
  }
  const configured = ['oauth2', 'app_only', 'destination'].includes(mode) || (mode === 'none' && validators.carriesPublicConfig(url));
  const oauth = configured ? oauthConfig.cleanOAuth(raw, mode, url) : undefined;
  const error = validators.validateOAuth(oauth, mode, url);
  if (error) return {error};
  // Only the hint "a secret is stored" of the next time the entry is opened; the server does not read it.
  if (oauth && oauth.dcr !== true && (mode === 'oauth2' || mode === 'app_only')) oauth.has_client_secret = !!oauth.client_secret || stored.has_client_secret === true;
  return {entry: {url, auth_mode: mode, ...(oauth ? {oauth} : {})}};
}

/** One line about an entry: what it reaches and as whom. */
export function serverView(server: McpServer, text: Text) {
  const builtin = findBuiltin(server.url), o = (server.oauth || {}) as Record<string, any>;
  const may = Object.entries({allow_write: 'writes', allow_send: 'sends', allow_comment: 'comments', allow_approve: 'approves', allow_upload: 'uploads', allow_push: 'pushes', allow_pull_request: 'opens pull requests', allow_select: 'own SELECT'})
    .filter(([key]) => o[key] === true).map(([, word]) => word);
  const reach = o.services?.join(', ') || o.queries?.join(', ') || o.systems?.map((x: any) => x.name).join(', ') || o.destination || (builtin ? '' : server.url);
  return {title: builtin ? text(builtin.titleKey) : hostOf(server.url), detail: reach, mode: text(AUTH_MODE_TEXT_KEYS[server.auth_mode] || server.auth_mode), may: may.join(', '), icon: builtin ? 'tool' : 'plug-connected',
    user: server.auth_mode === 'jwt' || server.auth_mode === 'oauth2' || o.user_context === true};
}
function hostOf(url: string): string { try { return new URL(url).host; } catch { return url; } }
export const isRemote = isRemoteUrl;

/** The switches that let an agent act, by what they open. */
const ACTS: Record<string, string> = {
  allow_send: 'send messages', allow_comment: 'post comments', allow_upload: 'store files', allow_push: 'push to its branches', allow_pull_request: 'open pull requests',
  allow_select: 'run its own SELECT on the monitoring views', allow_select_all: 'run its own SELECT on every schema the database user can read, business and personal data included'
};
/** What this save lets the agent do that it could not do before. OData writes and approvals are asked about by their own rules. */
export function newlyAllowed(before: McpServer[], after: McpServer[], text: Text): string[] {
  const block = (s?: McpServer) => ((s?.oauth || {}) as OAuthClient & Record<string, any>);
  const key = (url: string) => url.trim().replace(/\/+$/, '').toLowerCase();
  const lines: string[] = [];
  for (const server of after) {
    const now = block(server), was = block(before.find(s => key(s.url) === key(server.url)));
    for (const [flag, words] of Object.entries(ACTS)) {
      const added = (now.systems || []).filter((x: any) => !(was.systems || []).some((y: any) => y.name === x.name && y.destination === x.destination));
      if (now[flag] === true && (was[flag] !== true || added.length)) lines.push(`${serverView(server, text).title}: ${words}${server.url === 'builtin:hana' ? ` (${(was[flag] === true ? added : now.systems).map((x: any) => x.name).join(', ')})` : ''}`);
    }
  }
  return lines;
}
export const odata = odataEntry;
