import {test, expect, type Page} from '@playwright/test';

// The backend is a fake: shapes and texts follow agents/webchat/dashboard_routes.py. The live run is in dashboards.live.spec.ts.
const SHOTS = process.env.SHOTS || '';
const shot = async (page: Page, name: string, project: string) => { if (SHOTS) { await page.waitForTimeout(700); await page.screenshot({path: `${SHOTS}/${name}-${project}.png`, scale: 'css'}); } };
const ago = (minutes: number) => new Date(Date.now() - minutes * 60000).toISOString();
test.use({timezoneId: 'Asia/Kolkata', locale: 'en-US'});

const LAYOUT = {version: 2, title: 'Open orders', widgets: [
  {id: 'open', type: 'kpi', title: 'Open orders', value: 'totals.open', format: 'number', delta: 'totals.change', delta_label: 'vs last week', better: 'lower', trend: 'totals.trend', size: 1},
  {id: 'value', type: 'kpi', title: 'Value', value: 'totals.value', format: 'currency', unit: '€', size: 1},
  {id: 'late', type: 'kpi', title: 'Late', value: 'totals.late', format: 'percent', size: 1},
  {id: 'month', type: 'bar', title: 'Orders by month', items: 'months', x: 'month', x_label: 'Month', y: [{label: 'New', path: 'new'}, {label: 'Closed', path: 'closed'}], stacked: true, format: 'number', size: 1, note: 'Without returns.'},
  {id: 'course', type: 'line', title: 'Course', items: 'months', x: 'month', y: [{label: 'New', path: 'new'}], format: 'number', size: 1},
  {id: 'share', type: 'pie', title: 'By region', items: 'regions', x: 'name', y: [{label: 'Orders', path: 'n'}], format: 'number', size: 1},
  {id: 'spread', type: 'scatter', title: 'Size and delay', items: 'months', x: 'new', x_label: 'New', y: [{label: 'Closed', path: 'closed'}], format: 'number', size: 1},
  {id: 'orders', type: 'table', title: 'The largest', items: 'orders', columns: [{label: 'Customer', path: 'customer', format: 'text'}, {label: 'Value', path: 'value', format: 'currency'}, {label: 'Due', path: 'due', format: 'date'}], size: 2},
  {id: 'todo', type: 'list', title: 'To do', items: 'orders', fields: {title: 'customer', subtitle: 'due', tag: 'state'}, tag_colors: {late: 'red', open: 'green'}, size: 1},
  {id: 'visits', type: 'agenda', title: 'Visits', items: 'visits', fields: {start: 'start', end: 'end', title: 'what'}, expand: [{label: 'Contact', path: 'who'}], size: 1},
  {id: 'words', type: 'text', title: 'In short', value: 'summary', size: 2},
  {id: 'secret', type: 'text', title: 'Hidden one', text: 'You do not see me', hidden: true, size: 1},
  {id: 'later', type: 'unsupported', title: 'From the future', size: 1}
]};
const DATA = (n = 0) => ({totals: {open: 12400 + n, change: -3, value: 1234.5, late: 7.5, trend: [9, 7, 8, 5]},
  months: [{month: 'Oct', new: 30, closed: 20}, {month: 'Nov', new: 24, closed: null}, {month: 'Dec', new: 41, closed: 38}], regions: [{name: 'North', n: 12}, {name: 'South', n: 7}],
  orders: Array.from({length: 120}, (_, i) => ({customer: i ? `Customer ${String(i).padStart(3, '0')}` : '<b>Alder</b> & Sons', value: i === 5 ? null : 1000 - i * 5, due: '2027-01-05', state: i % 2 ? 'open' : 'late'})),
  visits: [{start: '2027-01-05T20:00:00Z', end: '2027-01-05T21:30:00Z', what: 'Birch', who: 'Ada'}, {start: '2027-01-05', what: 'Fair', who: null}], summary: ['Three orders are late.', 'Nothing else.']});
const AGENTS = [{ref: 'admin:Reporter', name: 'Reporter', kind: 'admin', tier: 'basic'}, {ref: 'mine:1', name: 'My helper', kind: 'mine', tier: 'basic'}];
const dashboard = (id: string, title: string, more = {}) => ({id, title, description: 'What waits for delivery.', agent: {ref: 'admin:Reporter', name: 'Reporter', usable: true}, refresh_mode: 'manual', refreshing: false,
  last_refreshed_at: ago(90), last_refresh_status: 'ok', last_refresh_error: null, updated_at: ago(90), access: 'basic', refresh_prompt: 'The open orders.', layout: LAYOUT, revision: 1, stale_after_minutes: 60, stale: false, created_at: ago(900),
  snapshot: {id: 's0', created_at: ago(90), data: DATA()}, ...more});
const LIST = () => [dashboard('d1', 'Open orders'), dashboard('d2', 'Travel costs', {last_refresh_status: 'failed', last_refresh_error: 'sign_in_needed', description: null}),
  dashboard('d3', 'Old one', {agent: {ref: 'mine:9', name: null, usable: false}, last_refreshed_at: null, last_refresh_status: 'never'})];
const SPEC = {title: 'Items per team', description: 'From the tracker.', widgets: [
  {type: 'kpi', title: 'Open items', value: 23, delta: -3, delta_label: 'vs last week', better: 'lower', trend: [30, 28, 23]},
  {type: 'table', title: 'Teams', data: {columns: ['Team', 'Open'], rows: [['Data', 7], ['Platform', 12]]}},
  {type: 'bar', title: 'Done', data: {columns: ['Team', 'Done'], rows: [['Data', 62], ['Platform', 45]]}, x: 'Team', y: ['Done'], format: 'percent'}]};
const FILE = {id: 'f1', name: 'items.dashboard.json', media_type: 'application/vnd.sap-btp-agent.dashboard+json', size: 900};

async function fixture(page: Page, {on = true, rows = LIST() as any[], agents = AGENTS as any[], everything = false} = {}) {
  const state = {rows, calls: [] as string[], refuse: null as null | {status: number; detail: string}, polls: 0, finish: 1, after: {} as any};
  await page.route('**/admin/api/**', route => route.fulfill({status: 403, json: {detail: 'Admin scope required'}}));
  await page.route('**/inbox/api/**', route => route.fulfill({json: {waiting: 12}}));
  await page.route('**/chat/api/**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname, method = req.method();
    if (path.endsWith('/me')) return route.fulfill({json: {principal: 'test-user', developer: false, dashboards: on, connectors: true, memory: everything, channels: everything, routines: everything, max_routines: 5, approver: everything, models: [], limits: {max_files: 5}}});
    if (path.includes('/my/dashboards')) {
      const [, id, action] = path.replace('/chat/api/my/dashboards', '').split('/');
      if (method !== 'GET') state.calls.push(`${method} ${path.replace('/chat/api/my/dashboards', '')} ${req.postData() || ''}`.trim());
      if (id === 'agents') return route.fulfill({json: agents});
      if (!id) return route.fulfill({json: state.rows});
      if (method !== 'GET' && state.refuse) { const {status, detail} = state.refuse; return route.fulfill({status, json: {detail}}); }
      if (id === 'from-file') { const d = dashboard('new', req.postDataJSON().title, {last_refresh_status: 'never', last_refreshed_at: null}); state.rows = [d, ...state.rows]; return route.fulfill({status: 201, json: d}); }
      const at = state.rows.findIndex(r => r.id === id), row = state.rows[at];
      if (!row) return route.fulfill({status: 404, json: {detail: 'No such dashboard'}});
      if (method === 'DELETE') { state.rows = state.rows.filter(r => r.id !== id); return route.fulfill({status: 204}); }
      if (action === 'refresh') { state.polls = 0; state.rows[at] = {...row, refreshing: true, updated_at: ago(0)}; return route.fulfill({status: 202, json: {refreshing: true}}); }
      if (action === 'status') {
        if (row.refreshing && ++state.polls >= state.finish) state.rows[at] = {...row, refreshing: false, last_refresh_status: 'ok', last_refresh_error: null, last_refreshed_at: ago(0), stale: false, snapshot: {id: `s${Date.now()}`, created_at: ago(0), data: DATA(600)}, ...state.after};
        const now = state.rows[at];
        return route.fulfill({json: {refreshing: now.refreshing, last_refreshed_at: now.last_refreshed_at, last_refresh_status: now.last_refresh_status, last_refresh_error: now.last_refresh_error, snapshot_id: now.snapshot?.id || null}});
      }
      if (method === 'PATCH') {
        const {expected_updated_at, widgets, ...body} = req.postDataJSON();
        if (expected_updated_at !== row.updated_at) return route.fulfill({status: 409, json: {detail: 'The dashboard was changed meanwhile: reload it'}});
        const layout = widgets ? {...row.layout, widgets: widgets.map((w: any) => ({...row.layout.widgets.find((o: any) => o.id === w.id), hidden: w.hidden}))} : row.layout;
        state.rows[at] = {...row, ...body, layout, revision: row.revision + 1, updated_at: new Date().toISOString()};
      }
      return row.broken ? route.fulfill({status: 422, json: {detail: 'This dashboard cannot be shown in this version.'}}) : route.fulfill({json: state.rows[at]});
    }
    if (path.endsWith('/files/f1/preview')) return route.fulfill({json: {kind: 'dashboard', name: FILE.name, dashboard: SPEC}});
    if (path.endsWith('/catalog')) return route.fulfill({json: {agents: [{name: 'Reporter', ref: 'admin:Reporter', tier: 'basic'}], skills: []}});
    if (path.endsWith('/conversations')) return route.fulfill({json: [{id: 'c1', title: 'Items', updated_at: ago(5), status: 'idle'}]});
    if (path.endsWith('/conversations/c1')) return route.fulfill({json: {id: 'c1', title: 'Items', agent_ref: null, access: 'basic', status: 'idle', messages: [
      {id: 'm1', role: 'user', content: 'Show the open items per team as a dashboard.', status: 'done', parts: [], files: []},
      {id: 'm2', role: 'assistant', content: 'Here it is.', status: 'done', files: [], parts: [{type: 'agent', id: 'a', agent: 'Reporter', parent: null, status: 'done'}, {type: 'file', file_id: 'f1', name: FILE.name, media_type: FILE.media_type, size: 900}]}]}});
    return route.fulfill({json: []});
  });
  return state;
}
const button = (page: Page, name: string | RegExp) => page.getByRole('button', {name, exact: typeof name === 'string'});
const widget = (page: Page, text: string) => page.locator('cq-card.wsWidget').filter({has: page.getByText(text, {exact: true}).first()}).first();
// Its content is slotted: the dialog itself stands in a shadow root.
const form = (page: Page) => page.locator('cq-dialog[id$="dashboardForm--form"]');
const noSideways = (page: Page) => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

test('the list says how fresh each one is and what is wrong', async ({page}, info) => {
  await fixture(page, {everything: true});
  await page.goto('index.html');
  await button(page, 'Dashboards').click();
  const rows = page.locator('cq-item.wsDashboardRow');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('Refreshed: '); await expect(rows.nth(0)).toContainText('Reporter');
  await expect(rows.nth(1)).toContainText('The last refresh failed');
  await expect(rows.nth(2)).toContainText('Not refreshed since it was saved'); await expect(rows.nth(2)).toContainText('Its agent is gone');
  for (const name of ['Conversations', 'Agents', 'Dashboards', 'Routines', 'Memory', 'Connectors', 'Inbox, 12 waiting', 'Account of test-user']) await expect(button(page, name).first()).toBeInViewport({ratio: 1});
  await noSideways(page); await shot(page, 'dashboards', info.project.name);
  await page.getByRole('link', {name: /Open orders/}).click();
  await expect(page).toHaveURL(/#\/dashboards\/d1$/);
  await expect(page.locator('cq-heading:visible').filter({hasText: /^Open orders$/})).toBeVisible();
  await button(page, 'All dashboards').click();
  await expect(rows).toHaveCount(3);
});

test('every kind of widget is drawn, and texts stay texts', async ({page}, info) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await fixture(page);
  await page.goto('index.html#/dashboards/d1');
  await expect(page.locator('cq-card.wsWidget')).toHaveCount(12);
  const tile = page.locator('cq-tile').first();
  await expect(tile).toContainText('12.4K'); await expect(tile).toContainText('−3'); await expect(tile).toContainText('vs last week');
  await expect(page.locator('cq-tile').nth(1)).toContainText('1,234.50'); await expect(page.locator('cq-tile').nth(2)).toContainText('7.5');
  for (const kind of ['cq-chart.wsChart', 'cq-pie.wsChart', 'cq-scatter.wsChart']) await expect(page.locator(`${kind} [part~=plot], ${kind} svg`).first()).toBeVisible();
  await expect(page.getByText('Without returns.')).toBeVisible();
  await expect(widget(page, 'The largest')).toContainText('<b>Alder</b> & Sons'); await expect(widget(page, 'The largest')).toContainText('Jan 5, 2027');
  await expect(widget(page, 'To do')).toContainText('Jan 5, 2027'); await expect(widget(page, 'To do').locator('cq-badge').first()).toHaveAttribute('variant', 'destructive');
  // 20:00 UTC is the next day here; the day without a time stays its day.
  const visits = widget(page, 'Visits');
  await expect(visits).toContainText('Tuesday, January 5, 2027'); await expect(visits).toContainText('All day');
  await expect(visits).toContainText('Wednesday, January 6, 2027'); await expect(visits).toContainText(/1:30\sAM – 3:00\sAM/);
  await button(page, 'Details of Birch').click(); await expect(visits.getByText('Ada')).toBeVisible();
  await expect(widget(page, 'In short')).toContainText('Three orders are late.');
  await expect(page.getByText('You do not see me')).toHaveCount(0);
  await expect(page.getByText('This part cannot be shown in this version.')).toBeVisible();
  await noSideways(page);
  // Every row of widgets is filled to its end.
  const ends = await page.locator('cq-card.wsWidget').evaluateAll(cards => { const last = new Map<number, number>(); for (const c of cards) { const b = c.getBoundingClientRect(); last.set(Math.round(b.top), Math.max(last.get(Math.round(b.top)) || 0, Math.round(b.right))); } return [...new Set(last.values())]; });
  expect(ends).toHaveLength(1);
  await page.locator('cq-tile').first().scrollIntoViewIfNeeded();
  await shot(page, 'dashboard', info.project.name);
  if (SHOTS) for (const [i, name] of ['By region', 'To do', 'In short'].entries()) { await widget(page, name).scrollIntoViewIfNeeded(); await shot(page, `dashboard-${i + 2}`, info.project.name); }
  expect(errors).toEqual([]);
});

test('a chart is shown as a table, and a table is sorted and grows', async ({page}) => {
  await fixture(page);
  await page.goto('index.html#/dashboards/d1');
  await button(page, 'As a table: Orders by month').click();
  const month = widget(page, 'Orders by month');
  await expect(month.locator('cq-data-table')).toContainText('Nov'); await expect(month.locator('cq-data-table')).toContainText('–');
  await button(page, 'As a chart: Orders by month').click();
  await expect(month.locator('cq-chart.wsChart [part~=plot]').first()).toBeVisible();
  const table = widget(page, 'The largest').locator('cq-data-table');
  await expect(table.locator('cq-data-row')).toHaveCount(100);
  await table.getByRole('button', {name: /^Value/}).first().click();
  // The lowest of all rows, not of those that were there.
  await expect(table.locator('cq-data-row').first()).toContainText('Customer 119');
  const todo = widget(page, 'To do').locator('cq-item');
  await expect(todo).toHaveCount(8);
  await button(page, 'Show more of To do').click(); await expect(todo).toHaveCount(100);
  await button(page, 'Show more of To do').click(); await expect(todo).toHaveCount(120);
});

test('a refresh keeps the data until the new is there', async ({page}, info) => {
  const state = await fixture(page); state.finish = 2;
  await page.goto('index.html#/dashboards/d1');
  await button(page, 'Refresh').click();
  await expect(button(page, 'Refreshing…')).toBeVisible(); await expect(page.locator('cq-tile').first()).toContainText('12.4K');
  await shot(page, 'dashboard-running', info.project.name);
  await expect(page.locator('cq-tile').first()).toContainText('13K', {timeout: 9000});
  await expect(page.getByText('Dashboard refreshed.')).toBeVisible(); await expect(button(page, 'Refresh')).toBeEnabled();
  expect(state.calls).toEqual(['POST /d1/refresh']);
});

test('what went wrong is said, with the way out', async ({page}, info) => {
  const state = await fixture(page);
  await page.goto('index.html#/dashboards/d2');
  await expect(page.getByText('A service this dashboard reads needs you to sign in again.')).toBeVisible();
  await expect(page.locator('cq-tile').first()).toContainText('12.4K');
  await shot(page, 'dashboard-failed', info.project.name);
  state.refuse = {status: 429, detail: 'Too many refreshes are running: try again in a moment'};
  await button(page, 'Refresh').click();
  await expect(page.getByText('Too many refreshes are running: try again in a moment')).toBeVisible(); await expect(button(page, 'Refresh')).toBeEnabled();
  await page.goto('index.html#/dashboards/d3'); await expect(button(page, 'Refresh')).toBeDisabled();
  await page.goto('index.html#/dashboards/nope'); await expect(page.getByText('This dashboard is not there')).toBeVisible();
  state.rows[0].broken = true; state.refuse = null;
  await page.goto('index.html#/dashboards/d1'); await expect(page.getByText('This dashboard cannot be shown')).toBeVisible();
  await button(page, 'Delete').click(); await page.locator('cq-alert-dialog').filter({hasText: 'Delete this dashboard?'}).getByRole('button', {name: 'Delete', exact: true}).click();
  await expect(page).toHaveURL(/#\/dashboards$/); await expect(page.locator('cq-item.wsDashboardRow')).toHaveCount(2);
  await page.goto('index.html#/dashboards/d2'); await button(page, 'Open Connectors').click(); await expect(page).toHaveURL(/#\/connectors$/);
});

test('one that is too old refreshes when it is opened, but not after a failure', async ({page}) => {
  const old = {refresh_mode: 'on_open', stale: true};
  const state = await fixture(page, {rows: [dashboard('d1', 'Old', old), dashboard('d2', 'Broken', {...old, last_refresh_status: 'failed', last_refresh_error: 'timeout'})]});
  await page.goto('index.html#/dashboards/d1');
  await expect(page.locator('cq-tile').first()).toContainText('13K', {timeout: 9000});
  await page.goto('index.html#/dashboards/d2'); await expect(page.getByText('It took longer than 5 minutes and was stopped.')).toBeVisible();
  expect(state.calls).toEqual(['POST /d1/refresh']);
});

test('editing: the order, what is hidden, and only what changed is sent', async ({page}, info) => {
  const state = await fixture(page);
  await page.goto('index.html#/dashboards/d1');
  const edit = async () => { await page.locator('cq-button[id$="dashboards--moreButton"]').click(); await page.getByRole('menuitem', {name: 'Edit'}).click(); await expect(form(page).getByRole('textbox', {name: 'Title'})).toBeVisible(); };
  await edit();
  await expect(form(page).locator('cq-item')).toHaveCount(13);
  await page.getByRole('button', {name: /^Move Value\./}).focus(); await page.keyboard.press('ArrowUp');
  await expect(form(page).locator('cq-item').first()).toHaveAttribute('heading', 'Value');
  await button(page, 'Hide Late').click();
  await shot(page, 'dashboard-edit', info.project.name);
  await form(page).getByRole('textbox', {name: 'Title'}).fill('Orders'); await form(page).getByRole('button', {name: 'Save', exact: true}).click();
  await expect(page.locator('cq-heading:visible').filter({hasText: /^Orders$/})).toBeVisible();
  await expect(page.locator('cq-tile')).toHaveCount(2); await expect(page.locator('cq-tile').first()).toContainText('1,234.50');
  const body = JSON.parse(state.calls[0].replace('PATCH /d1 ', ''));
  expect(Object.keys(body).sort()).toEqual(['expected_updated_at', 'title', 'widgets']); expect(body.widgets[0]).toEqual({id: 'value', hidden: false}); expect(body.widgets).toHaveLength(13);
  // A refresh elsewhere moved the stamp: sent again by itself. A change by hand is said, and nothing typed is lost.
  state.rows[0] = {...state.rows[0], updated_at: ago(1)};
  await edit(); await form(page).getByRole('textbox', {name: 'Title'}).fill('Orders 2'); await form(page).getByRole('button', {name: 'Save', exact: true}).click();
  await expect(page.locator('cq-heading:visible').filter({hasText: /^Orders 2$/})).toBeVisible();
  await edit(); state.rows[0] = {...state.rows[0], title: 'From elsewhere', revision: 9, updated_at: ago(2)};
  await form(page).getByRole('textbox', {name: 'Title'}).fill('Orders 3'); await form(page).getByRole('button', {name: 'Save', exact: true}).click();
  await expect(page.getByText('This dashboard was changed elsewhere in the meantime.', {exact: false})).toBeVisible(); await expect(form(page).getByRole('textbox', {name: 'Title'})).toHaveValue('Orders 3');
  await form(page).getByRole('button', {name: 'Save', exact: true}).click(); await expect(page.locator('cq-heading:visible').filter({hasText: /^Orders 3$/})).toBeVisible();
});

test('a dashboard of an answer is shown beside it and saved', async ({page}, info) => {
  const state = await fixture(page);
  await page.goto('index.html#/chat/c1');
  await button(page, /items\.dashboard\.json/).click();
  await expect(page.locator('cq-heading:visible').filter({hasText: /^Items per team$/})).toBeVisible();
  await expect(page.locator('cq-tile')).toContainText('23'); await expect(page.locator('cq-chart.wsChart [part~=plot]').first()).toBeVisible(); await expect(widget(page, 'Done')).toHaveAttribute('description', 'In %'); await expect(page.locator('iframe')).toHaveCount(0);
  await noSideways(page); await shot(page, 'dashboard-answer', info.project.name);
  await button(page, 'Save this dashboard').click();
  const dialog = form(page);
  await expect(dialog.getByRole('textbox', {name: 'Title'})).toHaveValue('Items per team');
  await expect(dialog.getByRole('textbox', {name: 'What the agent should get'})).toHaveValue('Show the open items per team as a dashboard.');
  await expect(dialog.locator('cq-select').first()).toContainText('Reporter');
  await shot(page, 'dashboard-save', info.project.name);
  await dialog.getByRole('textbox', {name: 'Title'}).fill(''); await dialog.getByRole('button', {name: 'Save'}).click(); await expect(dialog.getByText('Give it a title.')).toBeVisible();
  await dialog.getByRole('textbox', {name: 'Title'}).fill('Items'); state.refuse = {status: 422, detail: 'You can have at most 50 dashboards'};
  await dialog.getByRole('button', {name: 'Save'}).click(); await expect(dialog.getByText('You can have at most 50 dashboards')).toBeVisible();
  state.refuse = null; await dialog.getByRole('button', {name: 'Save'}).click();
  await expect(page.getByText('Dashboard saved.')).toBeVisible();
  expect(JSON.parse(state.calls.at(-1)!.replace('POST /from-file ', ''))).toEqual({file_id: 'f1', title: 'Items', agent_ref: 'admin:Reporter', refresh_prompt: 'Show the open items per team as a dashboard.', refresh_mode: 'manual'});
  await page.locator('cq-toaster').getByRole('button', {name: 'Open', exact: true}).click(); await expect(page).toHaveURL(/#\/dashboards\/new$/);
});

test('switched off there is no place for it, and nothing to save', async ({page}) => {
  await fixture(page, {on: false});
  await page.goto('index.html#/chat/c1');
  await button(page, /items\.dashboard\.json/).click();
  await expect(page.locator('cq-tile')).toContainText('23'); await expect(button(page, 'Save this dashboard')).toHaveCount(0); await expect(button(page, 'Dashboards')).toHaveCount(0);
  await page.goto('index.html#/dashboards'); await expect(page.getByText('Dashboards are switched off')).toBeVisible();
});

test('without any the page leads to a conversation', async ({page}, info) => {
  await fixture(page, {rows: []});
  await page.goto('index.html#/dashboards');
  await shot(page, 'dashboards-none', info.project.name);
  await button(page, 'Ask for a dashboard').click();
  await expect(page.locator('cq-prompt-input')).toHaveJSProperty('value', 'Make a dashboard that shows ');
});
