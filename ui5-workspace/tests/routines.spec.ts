import {test, expect, type Page} from '@playwright/test';

// The backend is a fake: shapes and texts follow agents/webchat/routine_routes.py. The last test runs on the real routes.
const SHOTS = process.env.SHOTS || '';
const shot = async (page: Page, name: string, project: string) => { if (SHOTS) { await page.waitForTimeout(500); await page.screenshot({path: `${SHOTS}/${name}-${project}.png`, scale: 'css'}); } };
const soon = (hours: number) => new Date(Date.now() + hours * 3600000).toISOString();
const routine = (id: string, name: string, more = {}) => ({id, name, agent_ref: null, agent_name: null, prompt: 'Sum up what is open.', schedule: {kind: 'daily', time: '06:00', weekday: null}, enabled: true,
  next_run_at: soon(20), last_run_at: null, last_status: null, last_error: null, last_conversation_id: null, failures: 0, ...more});
const LIST = () => [routine('r1', 'Morning summary', {last_status: 'completed', last_run_at: soon(-4), last_conversation_id: 'c9'}),
  routine('r2', 'Weekly check', {agent_ref: 'admin:Helper', agent_name: 'Helper', enabled: false, next_run_at: null, schedule: {kind: 'weekly', time: '23:30', weekday: 6}, last_status: 'disabled', last_error: 'credential_required', last_run_at: soon(-30), failures: 5})];

// The zone is fixed, and one that has no summer time.
test.use({timezoneId: 'Asia/Kolkata', locale: 'en-US'});

async function fixture(page: Page, {on = true, rows = LIST() as any[], approver = false} = {}) {
  const state = {rows, calls: [] as string[], refuse: null as null | {status: number; detail: string}, reads: 0};
  await page.route('**/admin/api/**', route => route.fulfill({status: 403, json: {detail: 'Admin scope required'}}));
  await page.route('**/inbox/api/**', route => route.fulfill({json: {waiting: 12}}));
  await page.route('**/chat/api/**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname, method = req.method();
    if (path.endsWith('/me')) return route.fulfill({json: {principal: 'test-user', developer: false, memory: true, connectors: true, channels: true, routines: on, max_routines: 3, approver, models: [], limits: {max_files: 5}}});
    if (path.includes('/my/routines')) {
      const rest = path.replace('/chat/api/my/routines', ''), id = rest.split('/')[1];
      if (method === 'GET') { state.reads++; return route.fulfill({json: state.rows}); }
      state.calls.push(`${method} ${rest} ${req.postData() || ''}`.trim());
      if (state.refuse) return route.fulfill({status: state.refuse.status, json: {detail: state.refuse.detail}});
      const at = state.rows.findIndex(r => r.id === id);
      if (method === 'DELETE') { state.rows = state.rows.filter(r => r.id !== id); return route.fulfill({status: 204}); }
      if (rest.endsWith('/run')) { state.rows[at] = {...state.rows[at], last_status: 'running'}; return route.fulfill({status: 202, json: {started: true}}); }
      const row = {...(at < 0 ? routine('new', '') : state.rows[at]), ...req.postDataJSON()};
      if (at < 0) state.rows = [...state.rows, row]; else state.rows[at] = row;
      return route.fulfill({status: at < 0 ? 201 : 200, json: row});
    }
    if (path.endsWith('/catalog')) return route.fulfill({json: {agents: [{name: 'Helper', ref: 'admin:Helper', tier: 'basic'}, {name: 'Expert', ref: 'admin:Expert', tier: 'advanced'}], skills: []}});
    if (path.endsWith('/my/agents')) return route.fulfill({json: [{id: '1', name: 'My helper', ref: 'mine:1', tier: 'basic'}]});
    return route.fulfill({json: []});
  });
  return state;
}
const button = (page: Page, name: string | RegExp) => page.getByRole('button', {name, exact: typeof name === 'string'});
const box = (page: Page, name: string) => page.getByRole('textbox', {name, exact: true});
const cards = (page: Page) => page.locator('cq-card.wsRoutine');

test('the list says when it runs on the reader’s clock, and how it went', async ({page}, info) => {
  await fixture(page, {approver: true});
  await page.goto('index.html');
  await button(page, 'Routines').click();
  await expect(cards(page).nth(0)).toContainText('Orchestrator, every day at 11:30 AM');
  await expect(cards(page).nth(0)).toContainText('Last run completed');
  await expect(page.getByRole('link', {name: 'Open the last answer'})).toHaveAttribute('href', '#/chat/c9');
  // Sunday 23:30 UTC is Monday morning here.
  await expect(cards(page).nth(1)).toContainText('Helper, every Monday at 5:00 AM');
  await expect(cards(page).nth(1)).toContainText('It was switched off after 5 failed runs in a row. A tool needed your sign-in');
  await expect(page.getByText('2 of 3')).toBeVisible();
  // Every place of the rail is there, also on a phone.
  for (const name of ['Conversations', 'Channels', 'Agents', 'Routines', 'Memory', 'Connectors', 'Inbox, 12 waiting', 'Account of test-user']) await expect(button(page, name).first()).toBeInViewport({ratio: 1});
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await shot(page, 'routines', info.project.name);
});

test('a button shows one tooltip, in the rail beside it', async ({page}, info) => {
  test.skip(info.project.name !== 'desktop', 'a finger does not hover');
  await fixture(page, {approver: true});
  await page.goto('index.html');
  const tips = () => page.evaluate(() => {
    const found: {text: string; left: number}[] = [];
    const walk = (root: Document | ShadowRoot) => root.querySelectorAll('*').forEach(e => {
      if (e.matches('[popover]:popover-open')) found.push({text: e.textContent!.trim(), left: e.getBoundingClientRect().left});
      if (e.shadowRoot) walk(e.shadowRoot);
    });
    walk(document); return found;
  });
  for (const name of ['Conversations', 'Channels', 'Agents', 'Routines', 'Memory', 'Connectors', 'Inbox, 12 waiting']) {
    const place = button(page, name).first(); await place.hover();
    const box = (await place.boundingBox())!;
    expect(Math.abs(box.width - box.height)).toBeLessThan(1);
    await expect.poll(async () => (await tips()).map(t => t.text)).toEqual([name.split(',')[0]]);
    expect((await tips())[0].left).toBeGreaterThanOrEqual(box.x + box.width);
    // The icon stays light on dark under the pointer.
    if (name === 'Channels') await expect.poll(() => place.evaluate(e => { const sum = (c: string) => c.match(/\d+/g)!.slice(0, 3).reduce((n, x) => n + Number(x), 0), s = getComputedStyle(e); return sum(s.color) - sum(s.backgroundColor); })).toBeGreaterThan(300);
    if (name === 'Channels') await shot(page, 'tooltip', info.project.name);
  }
  await button(page, 'Conversations list').hover();
  await expect.poll(async () => (await tips()).map(t => t.text)).toEqual([expect.stringMatching(/ the conversations$/)]);
});

test('a new routine is checked and sent in UTC', async ({page}, info) => {
  const state = await fixture(page, {rows: []});
  await page.goto('index.html#/routines');
  await button(page, 'New routine').click();
  await expect(box(page, 'Name')).toBeFocused();
  await button(page, 'Save routine').click();
  await expect(page.getByText('Write what the agent should do.')).toBeVisible();
  expect(state.calls).toEqual([]);
  await box(page, 'Name').fill('Monday plan');
  await box(page, 'Prompt').fill('Plan the week.');
  await page.getByRole('combobox', {name: 'Agent'}).click();
  await expect(page.getByRole('option', {name: /Expert/})).toHaveCount(0);
  await page.getByRole('option', {name: /^My helper/}).click();
  await page.getByRole('combobox', {name: 'Repeats'}).click();
  await page.getByRole('option', {name: 'Every week'}).click();
  await expect(page.getByRole('combobox', {name: 'On', exact: true})).toBeVisible();
  const time = page.locator('cq-time-input input').first();
  await time.fill('4:15 AM'); await time.blur();
  await shot(page, 'routine-form', info.project.name);
  await button(page, 'Save routine').click();
  await expect(cards(page)).toContainText('every Monday at 4:15 AM');
  expect(JSON.parse(state.calls[0].slice(6))).toEqual({name: 'Monday plan', agent_ref: 'mine:1', prompt: 'Plan the week.', schedule: {kind: 'weekly', time: '22:45', weekday: 6}, enabled: true});
});

test('a refusal goes to its field; closing with changes asks first', async ({page}) => {
  const state = await fixture(page);
  await page.goto('index.html#/routines');
  await button(page, 'Edit Weekly check').click();
  await expect(page.locator('cq-time-input input').first()).toHaveValue(/^0?5:00 AM$/);
  state.refuse = {status: 422, detail: 'Routines run with basic access: pick an agent that does not need advanced access'};
  await box(page, 'Prompt').fill('Something else');
  await button(page, 'Save routine').click();
  await expect(page.getByText('pick an agent that does not need advanced access')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText('Discard changes?')).toBeVisible();
  await page.locator('cq-alert-dialog').filter({hasText: 'Discard changes?'}).getByRole('button', {name: 'Cancel', exact: true}).click();
  await expect(box(page, 'Prompt')).toHaveValue('Something else');
  // Unchanged fields go back as they came.
  expect(JSON.parse(state.calls[0].slice(8)).schedule).toEqual({kind: 'weekly', time: '23:30', weekday: 6});
});

test('switch, run and delete; what is refused is said on the card', async ({page}) => {
  const state = await fixture(page);
  await page.goto('index.html#/routines');
  state.refuse = {status: 422, detail: 'Unknown agent'};
  const toggle = page.getByRole('switch', {name: 'Run Weekly check on its schedule'});
  await toggle.click();
  await expect(cards(page).nth(1)).toContainText('Unknown agent');
  await expect(toggle).not.toBeChecked();
  state.refuse = null;
  await toggle.click();
  await expect(toggle).toBeChecked();
  await button(page, 'Run now: Morning summary').click();
  await expect(button(page, 'Running: Morning summary')).toBeDisabled();
  // The end of the run is seen without a click.
  state.rows[0] = {...state.rows[0], last_status: 'failed', last_error: 'timeout', last_run_at: soon(0)};
  await expect(cards(page).nth(0)).toContainText('It took longer than 10 minutes and was stopped.', {timeout: 9000});
  await button(page, 'Delete Morning summary').click();
  await page.locator('cq-alert-dialog').filter({hasText: 'Delete this routine?'}).getByRole('button', {name: 'Delete', exact: true}).click();
  await expect(cards(page)).toHaveCount(1);
  expect(state.calls.map(c => c.split(' {')[0])).toEqual(['PUT /r2', 'PUT /r2', 'POST /r1/run', 'DELETE /r1']);
  expect(JSON.parse(state.calls[1].slice(8))).toEqual({name: 'Weekly check', agent_ref: 'admin:Helper', prompt: 'Sum up what is open.', schedule: {kind: 'weekly', time: '23:30', weekday: 6}, enabled: true});
});

test('full, and switched off', async ({page}) => {
  await fixture(page, {rows: [...LIST(), routine('r3', 'Third')]});
  await page.goto('index.html#/routines');
  await expect(page.getByText('You have as many routines as you can have.')).toBeVisible();
  await expect(button(page, 'New routine').first()).toBeDisabled();
  await page.unrouteAll();
  await fixture(page, {on: false});
  await page.reload();
  await expect(page.getByText('Routines are switched off')).toBeVisible();
  await expect(button(page, 'Routines')).toHaveCount(0);
});

test('on the real routes: added, run, its answer opened', async ({page}, info) => {
  const port = process.env.CHANNELS_LIVE;
  test.skip(!port, 'needs tests/e2e/channels_stream_server.py and CHANNELS_LIVE=<its port>');
  const name = `Live ${info.project.name}`;
  const base = `http://carla.localhost:${port}`, api = `${base}/chat/api/my/routines`;
  // Only what an earlier run of this very test left behind.
  const tidy = () => page.evaluate(async ([api, name]) => {
    for (const r of await (await fetch(api)).json()) if (r.name === name) await fetch(`${api}/${r.id}`, {method: 'DELETE', headers: {'X-Requested-With': 'XMLHttpRequest'}});
  }, [api, name]);
  await page.goto(`${base}/workspace/`);
  await tidy();
  await page.goto(`${base}/workspace/#/routines`);
  await button(page, 'New routine').first().click();
  await box(page, 'Name').fill(name); await box(page, 'Prompt').fill('Say hello.');
  await button(page, 'Save routine').click();
  const card = cards(page).filter({hasText: name});
  await expect(card).toContainText('every day at 7:00 AM');
  await expect(card).toContainText(/Next run: To(day|morrow), 7:00 AM/);
  await button(page, `Run now: ${name}`).click();
  await expect(card).toContainText('Last run completed', {timeout: 20000});
  await card.getByRole('link', {name: 'Open the last answer'}).click();
  await expect(page.locator('cq-conversation').filter({visible: true})).toContainText('Hello from the scripted model.');
  await tidy();
});
