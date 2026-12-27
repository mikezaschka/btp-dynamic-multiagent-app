import {test, expect, type Page} from '@playwright/test';

// The backend is a fake: the shapes follow agents/connectors/user_routes.py and signin.py.
const SHOTS = process.env.SHOTS || '';
const shot = async (page: Page, name: string, project: string) => { if (SHOTS) await page.screenshot({path: `${SHOTS}/${name}-${project}.png`, scale: 'css'}); };
const item = (id: string, more: any = {}) => ({id, slug: id, type: 'outlook_mail', connector_type: 'outlook_mail', name: `Name ${id}`, description: '', audience: 'everyone', kind: 'personal', enabled: false, status: 'not_enabled', account: null, shares_sign_in: [], ...more});
const mail = (more: any = {}) => item('mail', {name: 'Work mail', description: 'Read and answer your mail.', shares_sign_in: ['cal'], ...more});
const cal = (more: any = {}) => item('cal', {name: 'Work calendar', type: 'outlook_calendar', connector_type: 'outlook_calendar', shares_sign_in: ['mail'], ...more});

async function fixture(page: Page, items: any[], {on = true, messages = [] as any[], limit = 10} = {}) {
  const state = {items, calls: [] as string[], refuse: null as null | {status: number; detail: string}, signsIn: true, lists: 0};
  // The window of the provider is a page of its own.
  await page.context().route('**/chat/api/my/connectors/*/sign-in', async route => {
    const id = new URL(route.request().url()).pathname.split('/').at(-2)!;
    state.calls.push(`${route.request().method()} ${id}/sign-in`);
    const family = (i: any) => i.id === id || i.shares_sign_in.includes(id);
    if (route.request().method() === 'DELETE') {
      state.items = state.items.map(i => family(i) ? {...i, status: i.enabled ? 'needs_sign_in' : 'not_enabled', account: null} : i);
      return route.fulfill({json: {disconnected: [id]}});
    }
    if (state.signsIn) state.items = state.items.map(i => family(i) && i.enabled ? {...i, status: 'connected', account: 'me@example.test'} : i);
    return route.fulfill({contentType: 'text/html', body: '<p>Provider</p>'});
  });
  await page.route('**/admin/api/**', route => route.fulfill({status: 403, json: {detail: 'Admin scope required'}}));
  const chat = {id: 'conversation-1', title: 'Test', agent_ref: null, model: null, status: 'idle', access: 'basic', usage: {}, messages};
  await page.route('**/chat/api/**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname, method = req.method();
    if (path.endsWith('/sign-in')) return route.fallback();
    if (path.endsWith('/me')) return route.fulfill({json: {principal: 'test-user', developer: false, connectors: on, models: [], limits: {max_files: 5, max_file_bytes: 1000000}}});
    if (path.endsWith('/my/connectors')) { state.lists++; return route.fulfill({json: {limits: {enabled: limit}, connectors: state.items}}); }
    if (path.includes('/my/connectors/')) {
      const id = path.split('/').at(-1), {enabled} = req.postDataJSON();
      state.calls.push(`${method} ${id} ${enabled}`);
      if (state.refuse) return route.fulfill({status: state.refuse.status, json: {detail: state.refuse.detail}});
      state.items = state.items.map(i => i.id === id ? {...i, enabled, status: enabled ? i.kind === 'personal' ? 'needs_sign_in' : i.kind : 'not_enabled'} : i);
      return route.fulfill({json: state.items.find(i => i.id === id)});
    }
    if (path.endsWith('/catalog')) return route.fulfill({json: {agents: [], skills: []}});
    if (path.includes('/my/')) return route.fulfill({json: []});
    if (path.endsWith('/context')) return route.fulfill({status: 404, json: {detail: 'x'}});
    if (path.endsWith('/conversations')) return route.fulfill({json: [chat]});
    return route.fulfill({json: chat});
  });
  return state;
}
const row = (page: Page, name: string) => page.locator('cq-card.wsConnector').filter({hasText: name}).filter({has: page.locator('cq-text')});
const toggle = (page: Page, name: string) => page.getByRole('switch', {name: `Use ${name} in my conversations`, exact: true});
const button = (page: Page, name: string) => page.getByRole('button', {name, exact: true});

test('switch on, sign in once for both, disconnect after a question', async ({page}, info) => {
  const state = await fixture(page, [mail(), cal({enabled: true, status: 'needs_sign_in'}), item('docs', {name: 'Product docs', type: 'mcp', kind: 'shared', enabled: true, status: 'shared', audience: 'advanced'})]);
  await page.goto('index.html');
  await button(page, 'Connectors').click();
  await expect(page).toHaveURL(/#\/connectors$/);
  await expect(page.getByText('2 of 10 in use')).toBeVisible();
  await expect(page.getByText('Shared access, not your own account')).toBeVisible();
  await toggle(page, 'Work mail').click();
  await expect(page.getByText('3 of 10 in use')).toBeVisible();
  await expect(toggle(page, 'Work mail')).toBeChecked();
  // What is read, before the first sign-in.
  await expect(page.getByText('What you connect is read by the AI model.').first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await shot(page, 'connectors', info.project.name);
  const popup = page.waitForEvent('popup');
  await button(page, 'Sign in: Work mail').click();
  await expect(page.getByText('Waiting for the sign-in window…')).toBeVisible();
  await (await popup).waitForLoadState();
  await expect(page.getByText('Connected as me@example.test')).toHaveCount(2, {timeout: 8000});
  await expect(page.getByText('Waiting for the sign-in window…')).toBeHidden();
  await (await popup).close(); await page.bringToFront();
  await button(page, 'Disconnect Work mail').click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('Work mail and Work calendar share one sign-in');
  await shot(page, 'connectors-disconnect', info.project.name);
  await button(page, 'Cancel').click();
  expect(state.calls.filter(c => c.startsWith('DELETE'))).toEqual([]);
  await button(page, 'Disconnect Work mail').click();
  await button(page, 'Disconnect').click();
  await expect(page.getByText('Sign-in needed')).toHaveCount(2);
  expect(state.calls).toEqual(['PUT mail true', 'GET mail/sign-in', 'DELETE mail/sign-in']);
});

test('a refused change goes back and says why', async ({page}) => {
  const state = await fixture(page, [mail()]);
  state.refuse = {status: 409, detail: 'You can enable at most 10 connectors'};
  await page.goto('index.html#/connectors');
  await toggle(page, 'Work mail').click();
  await expect(page.locator('cq-alert').filter({hasText: 'You can enable at most 10 connectors'})).toBeVisible();
  await expect(toggle(page, 'Work mail')).not.toBeChecked();
  state.refuse = null;
  await toggle(page, 'Work mail').click();
  await expect(toggle(page, 'Work mail')).toBeChecked();
  await expect(page.locator('cq-alert').filter({hasText: 'at most 10', visible: true})).toHaveCount(0);
});

test('at the limit nothing more can be switched on; what is gone can be removed', async ({page}, info) => {
  const state = await fixture(page, [mail(), item('old', {name: 'Old tool', enabled: true, status: 'unavailable'})], {limit: 1});
  await page.goto('index.html#/connectors');
  await expect(toggle(page, 'Work mail')).toBeDisabled();
  await expect(page.getByText('All places are in use.')).toBeVisible();
  await expect(toggle(page, 'Old tool')).toHaveCount(0);
  await shot(page, 'connectors-limit', info.project.name);
  await button(page, 'Remove Old tool').click();
  await expect(row(page, 'Old tool')).toHaveCount(0);
  await expect(toggle(page, 'Work mail')).toBeEnabled();
  expect(state.calls).toEqual(['PUT old false']);
});

test('a closed sign-in window ends the wait; coming back reads the list again', async ({page}) => {
  const state = await fixture(page, [mail({enabled: true, status: 'sign_in_expired'})]);
  state.signsIn = false;
  await page.goto('index.html#/connectors');
  const popup = page.waitForEvent('popup');
  await button(page, 'Sign in again: Work mail').click();
  await (await popup).close();
  await expect(page.getByText('Waiting for the sign-in window…')).toBeHidden({timeout: 8000});
  await expect(button(page, 'Sign in again: Work mail')).toBeEnabled();
  state.items = [mail({enabled: true, status: 'connected', account: 'other@example.test'})];
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByText('Connected as other@example.test')).toBeVisible();
});

test('empty, failed and switched off', async ({page}) => {
  const state = await fixture(page, []);
  await page.goto('index.html#/connectors');
  await expect(page.getByText('No connectors yet')).toBeVisible();
  await page.route('**/chat/api/my/connectors', route => route.fulfill({status: 500, json: {}}));
  await page.reload();
  await expect(page.getByText('The connectors could not be loaded.')).toBeVisible();
  await page.unroute('**/chat/api/my/connectors');
  state.items = [mail()];
  // The route of the fixture answers again.
  await page.route('**/chat/api/my/connectors', route => route.fulfill({json: {limits: {enabled: 10}, connectors: [mail()]}}));
  await button(page, 'Try again').click();
  await expect(toggle(page, 'Work mail')).toBeVisible();
});

test('no place for connectors where they are switched off', async ({page}) => {
  const state = await fixture(page, [mail()], {on: false});
  await page.goto('index.html#/connectors');
  await expect(page.getByText('Connectors are switched off')).toBeVisible();
  await expect(button(page, 'Connectors')).toHaveCount(0);
  expect(state.lists).toBe(0);
});

test('an answer that misses a sign-in offers it, and an old notice goes away', async ({page}, info) => {
  const part = {type: 'connector', connector_id: 'mail', name: 'Work mail', status: 'needs_sign_in', connector_type: 'outlook_mail'};
  const state = await fixture(page, [mail({enabled: true, status: 'needs_sign_in'})], {messages: [{id: 'u1', role: 'user', content: 'Any mail?', parts: [], files: []}, {id: 'a1', role: 'assistant', status: 'done', content: 'I cannot read your mail yet.', files: [], parts: [part]}]});
  await page.goto('index.html#/chat/conversation-1');
  await expect(page.getByText('Work mail needs a sign-in before the agents can use it.')).toBeVisible();
  await shot(page, 'signin-part', info.project.name);
  const popup = page.waitForEvent('popup');
  await button(page, 'Sign in: Work mail').click();
  await popup;
  await expect(page.getByText('Work mail is connected. Send your message again to let the agents use it.')).toBeVisible({timeout: 8000});
  await expect(button(page, 'Sign in: Work mail')).toHaveCount(0);
  await page.reload();
  await expect(page.getByText('I cannot read your mail yet.')).toBeVisible();
  await expect(page.locator('cq-card.wsSignIn').filter({visible: true})).toHaveCount(0);
  expect(state.calls).toEqual(['GET mail/sign-in']);
});
