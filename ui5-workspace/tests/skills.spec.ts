import {test, expect, type Page} from '@playwright/test';

// The backend is a fake: shapes and texts follow agents/webchat/my_routes.py. The last test runs on the real routes.
const SHOTS = process.env.SHOTS || '';
const shot = async (page: Page, name: string, project: string) => { if (SHOTS) { await page.waitForTimeout(500); await page.screenshot({path: `${SHOTS}/${name}-${project}.png`, scale: 'css'}); } };
const skill = (id: string, name: string, description = '', content = 'Write short.') => ({id, name, description, content, source: 'mine', readonly: false});

async function fixture(page: Page, {skills = [skill('s1', 'House style', 'How we write'), skill('s2', 'Dates')] as any[]} = {}) {
  const state = {skills, calls: [] as [string, any][], refuse: null as null | {status: number; detail: any},
    agents: [{id: 'a1', ref: 'mine:a1', name: 'My helper', description: '', instructions: 'Answer.', skills: [{scope: 'mine', name: 'House style'}, {scope: 'admin', name: 'Dates'}], consults: [], connectors: null, model: null, deep: false, tier: 'basic'}] as any[]};
  await page.route('**/admin/api/**', route => route.fulfill({status: 403, json: {detail: 'Admin scope required'}}));
  await page.route('**/chat/api/**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname, method = req.method();
    if (path.endsWith('/me')) return route.fulfill({json: {principal: 'test-user', developer: false, models: [], limits: {max_files: 5}}});
    if (path.endsWith('/catalog')) return route.fulfill({json: {agents: [], skills: [{name: 'Dates', description: 'Shared date rules'}]}});
    const [, kind, id] = /\/my\/(skills|agents)\/?(.*)$/.exec(path) || [];
    if (!kind) return route.fulfill({json: []});
    const list = state[kind as 'skills' | 'agents'];
    if (method === 'GET') return route.fulfill({json: id ? list.find(x => x.id === id) : list});
    state.calls.push([`${method} ${kind} ${id}`.trim(), req.postDataJSON()]);
    if (state.refuse) return route.fulfill({status: state.refuse.status, json: {detail: state.refuse.detail}});
    if (method === 'DELETE') { state[kind as 'skills'] = list.filter(x => x.id !== id); return route.fulfill({status: 204}); }
    const row = {...(list.find(x => x.id === id) || {id: 'new'}), ...req.postDataJSON()};
    state[kind as 'skills'] = id ? list.map(x => x.id === id ? row : x) : [...list, row];
    return route.fulfill({status: id ? 200 : 201, json: row});
  });
  return state;
}
const button = (page: Page, name: string) => page.getByRole('button', {name, exact: true});
const box = (page: Page, name: string) => page.getByRole('textbox', {name, exact: true});
const rows = (page: Page) => page.locator('cq-item-group').filter({visible: true}).locator('cq-item');
const dialog = (page: Page, text: string) => page.locator('cq-alert-dialog').filter({hasText: text});
// Out of the page, not only on its way out.
const closed = (page: Page) => expect(page.locator('cq-dialog dialog').filter({visible: true})).toHaveCount(0);

test('own and shared skills are apart; the search covers them', async ({page}, info) => {
  await fixture(page);
  await page.goto('index.html#/agents/skills');
  await expect(rows(page)).toHaveCount(3);
  // An own and a shared skill may have one name: only the shared one is used here.
  await expect(rows(page).nth(0)).toContainText('1 agent');
  await expect(rows(page).nth(1)).not.toContainText('1 agent');
  await shot(page, 'skills', info.project.name);
  await rows(page).nth(2).click();
  await expect(page.getByText('The text of a shared skill is managed by your administrator.')).toBeVisible();
  await expect(button(page, 'Save skill')).toBeHidden();
  await button(page, 'Close').last().click(); await closed(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (info.project.name === 'phone') return;
  await page.getByRole('searchbox', {name: 'Search skills'}).fill('how we');
  await expect(rows(page)).toHaveCount(1);
  await page.getByRole('searchbox', {name: 'Search skills'}).fill('nothing');
  await expect(page.getByText('No matching skills')).toBeVisible();
});

test('a new skill is checked and sent; a refusal goes to its field', async ({page}, info) => {
  const state = await fixture(page);
  await page.goto('index.html#/agents/skills');
  await button(page, 'New skill').click();
  await expect(box(page, 'Name')).toBeFocused();
  await box(page, 'Name').fill('dates');
  await button(page, 'Save skill').click();
  await expect(page.getByText('You already have a skill of this name.')).toBeVisible();
  await expect(page.getByText('Write what the agent should know or do.')).toBeVisible();
  expect(state.calls).toEqual([]);
  await box(page, 'Name').fill(' Tone '); await box(page, 'Description').fill('Friendly'); await box(page, 'Text').fill('# Tone\nBe kind.');
  await shot(page, 'skill-form', info.project.name);
  state.refuse = {status: 409, detail: 'a skill of this name exists'};
  await button(page, 'Save skill').click();
  await expect(page.getByText('You already have a skill of this name.')).toBeVisible();
  state.refuse = {status: 422, detail: 'You have reached the limit of 100 personal skills'};
  await button(page, 'Save skill').click();
  await expect(page.getByText('You have reached the limit of 100 personal skills')).toBeVisible();
  state.refuse = null;
  await button(page, 'Save skill').click();
  await expect(rows(page)).toHaveCount(4);
  expect(state.calls.at(-1)).toEqual(['POST skills', {name: 'Tone', description: 'Friendly', content: '# Tone\nBe kind.'}]);
});

test('an own skill is changed and deleted, with what it means for the agents', async ({page}) => {
  const state = await fixture(page);
  await page.goto('index.html#/agents/skills');
  await rows(page).nth(0).click();
  await expect(page.getByText('Used by My helper. A change applies to it.')).toBeVisible();
  await box(page, 'Text').fill('Write long.');
  await page.keyboard.press('Escape');
  await dialog(page, 'Discard changes?').getByRole('button', {name: 'Cancel', exact: true}).click();
  await expect(box(page, 'Text')).toHaveValue('Write long.');
  await button(page, 'Save skill').click(); await closed(page);
  expect(state.calls).toEqual([['PUT skills s1', {name: 'House style', description: 'How we write', content: 'Write long.'}]]);
  await rows(page).nth(0).click();
  await button(page, 'Delete').first().click();
  await expect(dialog(page, 'Delete this skill?')).toContainText('It is also taken out of My helper.');
  await dialog(page, 'Delete this skill?').getByRole('button', {name: 'Delete', exact: true}).click();
  await expect(rows(page)).toHaveCount(2);
  expect(state.calls.at(-1)![0]).toBe('DELETE skills s1');
});

test('a skill made in the form of an agent is chosen there, and the form is kept', async ({page}, info) => {
  const state = await fixture(page);
  await page.goto('index.html#/agents/mine/a1');
  await box(page, 'Description').fill('Changed');
  await button(page, 'New skill').click();
  const form = page.locator('cq-dialog[open]');
  await form.getByRole('textbox', {name: 'Name', exact: true}).fill('Tone'); await box(page, 'Text').fill('Be kind.');
  await button(page, 'Save skill').click(); await closed(page);
  await expect(page.getByRole('checkbox', {name: 'Tone (yours)', exact: true})).toBeChecked();
  await expect(box(page, 'Description')).toHaveValue('Changed');
  await shot(page, 'skill-in-agent', info.project.name);
  await button(page, 'Save agent').click();
  await expect.poll(() => state.calls.at(-1)![0]).toBe('PUT agents a1');
  expect(state.calls.at(-1)![1]).toMatchObject({description: 'Changed', skills: expect.arrayContaining([{scope: 'mine', name: 'House style'}, {scope: 'admin', name: 'Dates'}, {scope: 'mine', name: 'Tone'}])});
  expect(state.calls.at(-1)![1].skills).toHaveLength(3);
});

test('without skills the page says what one is', async ({page}) => {
  await fixture(page, {skills: []});
  await page.route('**/chat/api/catalog*', route => route.fulfill({json: {agents: [], skills: []}}));
  await page.goto('index.html#/agents/skills');
  await expect(page.getByText('A skill holds instructions you write once')).toBeVisible();
  await button(page, 'New skill').last().click();
  await expect(box(page, 'Name')).toBeFocused();
});

test('on the real routes: added, renamed in the agent too, deleted', async ({page}, info) => {
  const port = process.env.CHANNELS_LIVE;
  test.skip(!port, 'needs tests/e2e/channels_stream_server.py and CHANNELS_LIVE=<its port>');
  const base = `http://carla.localhost:${port}`, name = `Live ${info.project.name}`;
  const call = (path: string, method = 'GET', body?: any) => page.evaluate(async ([path, method, body]) => {
    const r = await fetch(`/chat/api/my/${path}`, {method, headers: {'X-Requested-With': 'XMLHttpRequest', 'Content-Type': 'application/json'}, body: body && JSON.stringify(body)});
    return r.status === 204 ? null : r.json();
  }, [path, method, body] as const);
  // Only what an earlier run of this very test left behind.
  const tidy = async () => { for (const kind of ['agents', 'skills']) for (const x of await call(kind)) if (x.name.startsWith(name)) await call(`${kind}/${x.id}`, 'DELETE'); };
  await page.goto(`${base}/workspace/`); await tidy();
  await page.goto(`${base}/workspace/#/agents/skills`);
  await button(page, 'New skill').first().click();
  await box(page, 'Name').fill(name); await box(page, 'Text').fill('Say hello.');
  await button(page, 'Save skill').click();
  await expect(rows(page).filter({hasText: name})).toBeVisible();
  const agent = await call('agents', 'POST', {name: `${name} agent`, instructions: 'Answer.', skills: [{scope: 'mine', name}]});
  await page.reload();
  await rows(page).filter({hasText: name}).click();
  await expect(page.getByText(`Used by ${name} agent.`)).toBeVisible();
  await box(page, 'Name').fill(`${name} two`);
  await button(page, 'Save skill').click(); await closed(page);
  expect((await call(`agents/${agent.id}`)).skills).toEqual([{scope: 'mine', name: `${name} two`}]);
  await rows(page).filter({hasText: `${name} two`}).click();
  await button(page, 'Delete').first().click();
  await dialog(page, 'Delete this skill?').getByRole('button', {name: 'Delete', exact: true}).click();
  await expect(rows(page).filter({hasText: name})).toHaveCount(0);
  expect((await call(`agents/${agent.id}`)).skills).toEqual([]);
  await tidy();
});
