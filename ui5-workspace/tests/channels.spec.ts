import {test, expect, type Page} from '@playwright/test';

// The backend is a fake: shapes and texts follow agents/webchat/channel_routes.py and channel_live.py.
// tests/channels.live.spec.ts runs two people against the real routes.
const SHOTS = process.env.SHOTS || '';
const shot = async (page: Page, name: string, project: string) => { if (SHOTS) await page.screenshot({path: `${SHOTS}/${name}-${project}.png`, scale: 'css'}); };
const ME = 'me@example.org', BEN = 'ben@example.org';
const at = (minutes: number) => new Date(Date.now() - minutes * 60000).toISOString();
const person = (position: number, who: string, content: string, more = {}) => ({id: `p${position}`, position, role: 'user', author_kind: 'person', author: who, author_name: who === ME ? 'Me' : 'Ben Carter', content, parts: [], status: 'done', created_at: at(30 - position), mention_id: null, files: [], ...more});
const agent = (position: number, name: string, content: string, mention: string, more = {}) => ({...person(position, name, content), id: `a${position}`, role: 'assistant', author_kind: 'agent', author_name: name, mention_id: mention, ...more});
const mention = (id: string, name: string, status: string, more = {}) => ({id, message_id: 'p1', agent: name, requested_by: ME, requested_by_name: 'Me', depth: 0, status, error: null, parent_mention_id: null, handed_off_by: null, origin_message_id: 'p1', ...more});
type Event = [string, any];

async function fixture(page: Page, {role = 'owner', on = true, messages = [person(1, BEN, 'Hello <b>all</b>')] as any[], mentions = [] as any[], events = [] as Event[], stream = 200} = {}) {
  const state = {calls: [] as string[], refuse: null as null | {status: number; detail: string}, messages, mentions, events, stream, unread: 2, name: 'Release', streams: 0,
    members: [{principal: role === 'owner' ? ME : BEN, name: role === 'owner' ? 'Me' : 'Ben Carter', role: 'owner'}, {principal: role === 'owner' ? BEN : ME, name: role === 'owner' ? 'Ben Carter' : 'Me', role: 'member'}],
    agents: [{name: 'Planner', description: 'Plans', tier: 'basic', channel_safe: false, answering: true}] as any[], invite: false};
  const detail = () => ({id: 'c1', name: state.name, owner: state.members[0].principal, role, access: 'basic', members: state.members, agents: state.agents, invite: {active: state.invite}, notice: ''});
  await page.route('**/admin/api/**', route => route.fulfill({status: 403, json: {detail: 'Admin scope required'}}));
  await page.route('**/chat/api/**', async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname, method = req.method();
    if (path.endsWith('/me')) return route.fulfill({json: {principal: ME, developer: false, memory: true, connectors: true, channels: on, approver: false, models: [], limits: {max_files: 5, max_file_bytes: 1000000, media_types: ['text/plain']}}});
    if (path.endsWith('/users')) return route.fulfill({json: [{principal: BEN, name: 'Ben Carter', email: BEN}, {principal: 'carla@example.org', name: 'Carla Diaz', email: 'carla@example.org'}]});
    if (path.includes('/channels')) {
      const rest = path.replace('/chat/api/channels', '');
      if (rest === '/c1/stream') {
        state.streams++;
        if (state.stream !== 200) return route.fulfill({status: state.stream, json: {detail: 'No such channel'}});
        const body = state.events.map(([type, data]) => `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`).join('') || ': ping\n\n';
        return route.fulfill({contentType: 'text/event-stream', body});
      }
      if (method !== 'GET' && rest !== '/c1/read') {
        state.calls.push(`${method} ${rest} ${rest.endsWith('/messages') ? '' : req.postData() || ''}`.trim());
        if (state.refuse) return route.fulfill({status: state.refuse.status, json: {detail: state.refuse.detail}});
      }
      if (rest === '/c1/read') { state.unread = 0; return route.fulfill({json: {position: 1}}); }
      if (rest === '' && method === 'GET') return route.fulfill({json: [{id: 'c1', name: state.name, owner: ME, role, unread: state.unread, updated_at: at(1), members: state.members.length, agents: state.agents.length, status: 'idle'}]});
      if (rest === '/join') return req.postDataJSON().token === 'good' ? route.fulfill({json: detail()}) : route.fulfill({status: 404, json: {detail: 'No such channel'}});
      if (rest.startsWith('/c1/messages')) {
        if (method === 'POST') { const m = person(state.messages.length + 1, ME, 'sent'); state.messages = [...state.messages, m]; return route.fulfill({status: 201, json: {message: m, mentions: []}}); }
        const after = Number(url.searchParams.get('after') || 0), before = Number(url.searchParams.get('before') || Infinity);
        return route.fulfill({json: state.messages.filter(m => m.position > after && m.position < before).slice(after ? 0 : -200)});
      }
      if (rest === '/c1/mentions') return route.fulfill({json: state.mentions});
      if (rest.includes('/mentions/')) {
        const m = state.mentions.find(x => rest.includes(x.id));
        Object.assign(m, rest.endsWith('/cancel') ? {status: 'failed', error: 'canceled'} : {status: req.postDataJSON().run ? 'queued' : 'declined'});
        return route.fulfill({json: m});
      }
      if (rest === '/c1/invite') { state.invite = method === 'POST'; return method === 'POST' ? route.fulfill({json: {url: 'https://app.example/chat#/join/good'}}) : route.fulfill({status: 204}); }
      if (rest === '/c1/members') { state.members = [...state.members, {principal: req.postDataJSON().principal, name: 'Carla Diaz', role: 'member'}]; return route.fulfill({json: detail()}); }
      if (rest.startsWith('/c1/members/')) { state.members = state.members.filter(m => m.principal !== decodeURIComponent(rest.split('/').at(-1)!)); return route.fulfill({status: 204}); }
      if (rest === '/c1/agents') { state.agents = [...state.agents, {name: req.postDataJSON().name, description: '', tier: 'basic', answering: true}]; return route.fulfill({json: detail()}); }
      if (rest === '/c1' && method === 'DELETE' || rest === '/c1/leave') return route.fulfill({status: 204});
      if (rest === '/c1' && method === 'PATCH') { state.name = req.postDataJSON().name; return route.fulfill({json: detail()}); }
      if (rest === '' || rest === '/c1') return route.fulfill({status: method === 'POST' ? 201 : 200, json: detail()});
      return route.fulfill({status: 404, json: {detail: 'No such channel'}});
    }
    if (path.endsWith('/catalog')) return route.fulfill({json: {agents: [{name: 'Planner', ref: 'admin:Planner', description: 'Plans'}, {name: 'Writer', ref: 'admin:Writer', description: 'Writes'}], skills: []}});
    if (path.includes('/my/')) return route.fulfill({json: []});
    if (path.endsWith('/conversations')) return route.fulfill({json: [{id: 'k1', title: 'Older question', updated_at: at(5), status: 'idle'}].filter(c => c.title.toLowerCase().includes((url.searchParams.get('q') || '').toLowerCase()))});
    return route.fulfill({json: []});
  });
  return state;
}
const button = (page: Page, name: string | RegExp) => page.getByRole('button', {name, exact: typeof name === 'string'});
// With a finger Enter is a new line: the button sends everywhere.
const send = (page: Page) => button(page, 'Send').click();
const field = (page: Page) => page.getByRole('textbox', {name: 'Message to the channel'});
const thread = (page: Page) => page.locator('.wsThread');
/** The one list of channels and conversations; a small window starts without it. */
async function list(page: Page) {
  const list = page.locator('.wsList');
  await expect(page.locator('.wsHead').filter({visible: true}).first()).toBeVisible();
  // In a narrow window the list opens by itself where no channel is chosen.
  await expect(async () => {
    if (!await list.isVisible()) await page.getByRole('button', {name: 'Conversations list', exact: true}).filter({visible: true}).click({timeout: 1000});
    await expect(list).toBeVisible({timeout: 1000});
  }).toPass();
  return list;
}
const error = (page: Page) => page.locator('cq-alert').filter({visible: true});

test('the list shows what is new; a channel is read as text and marked as read', async ({page}, info) => {
  await fixture(page, {messages: [person(1, BEN, 'Hello <b>all</b>'), person(2, ME, '@Planner a plan'), agent(3, 'Planner', '**Two** steps', 'm1', {files: [{id: 'f1', name: 'plan.pdf', media_type: 'application/pdf', size: 2048, url: '/chat/api/channels/c1/files/f1'}]})],
    mentions: [mention('m1', 'Planner', 'done')]});
  await page.goto('index.html');
  await expect(button(page, 'Conversations, 2 unread in channels')).toBeVisible();
  const rows = await list(page);
  // Channels and conversations are there together.
  await expect(rows.getByText('Older question')).toBeVisible();
  await shot(page, 'one-list', info.project.name);
  await button(page, 'Release, 2 unread').click();
  await expect(thread(page)).toContainText('Hello <b>all</b>');
  await expect(thread(page)).toContainText('Ben Carter');
  await expect(thread(page).locator('strong')).toHaveText('Two');
  await expect(page.getByRole('link', {name: 'Download plan.pdf'})).toHaveAttribute('href', '/chat/api/channels/c1/files/f1');
  await expect(button(page, 'Conversations')).toBeVisible();
  // Who wrote what: everybody from the same edge, an agent with its mark, the agent that is asked stands out.
  const messages = thread(page).locator('cq-message');
  await expect(messages.nth(1).locator('.author')).toHaveText('Me');
  await expect(messages.nth(2).locator('.author')).toHaveText('Planner');
  await expect(messages.nth(2).locator('.identity .tag')).toHaveText('Agent');
  await expect(messages.nth(1).locator('.identity .tag')).toHaveCount(0);
  await expect(messages.nth(1).locator('.mention')).toHaveText('@Planner');
  await expect(messages.nth(0).locator('.identity .time')).toHaveText(/^\s*\d{1,2}:\d\d [AP]M\s*$/);
  const lefts = await messages.locator('.author').evaluateAll(all => all.map(e => Math.round(e.getBoundingClientRect().left)));
  expect(new Set(lefts).size).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await shot(page, 'channel', info.project.name);
});

test('an @ offers the agents; a refused message comes back into the field', async ({page}) => {
  const state = await fixture(page);
  await page.goto('index.html#/channels/c1');
  await field(page).click(); await field(page).pressSequentially('@pl');
  await page.getByRole('option', {name: /Planner/}).click();
  await expect(field(page)).toHaveValue('@Planner ');
  await field(page).pressSequentially('go');
  state.refuse = {status: 413, detail: 'The message is too long'};
  await send(page);
  await expect(error(page)).toContainText('The message is too long');
  await expect(field(page)).toHaveValue('@Planner go');
  state.refuse = null;
  await send(page);
  await expect(thread(page)).toContainText('sent');
  await expect(field(page)).toHaveValue('');
  expect(state.calls).toEqual(['POST /c1/messages', 'POST /c1/messages']);
});

test('an answer is seen while it is written, and can be stopped', async ({page}, info) => {
  const state = await fixture(page, {messages: [person(1, BEN, '@Planner go')], mentions: [mention('m1', 'Planner', 'running', {requested_by: BEN, requested_by_name: 'Ben Carter'}), mention('m2', 'Writer', 'awaiting_confirm', {requested_by: BEN, requested_by_name: 'Ben Carter'})],
    events: [['message', agent(2, 'Planner', '', 'm1', {status: 'running'})], ['tool', {id: 't1', name: 'read_orders', status: 'running', mention_id: 'm1'}], ['text', {delta: 'Half an ', mention_id: 'm1'}], ['text', {delta: 'answer', mention_id: 'm1'}]]});
  await page.goto('index.html#/channels/c1');
  await expect(thread(page)).toContainText('Half an answer');
  await expect(thread(page)).toContainText('read_orders');
  await expect(page.getByText('Planner is answering')).toBeVisible();
  await expect(page.getByText('Writer waits until Ben Carter confirms')).toBeVisible();
  await expect(button(page, 'Run as me')).toHaveCount(0);
  // A new connection replays the turn: the text is there once.
  await expect.poll(() => state.streams).toBeGreaterThan(1);
  await expect(thread(page).getByText('Half an answer', {exact: true})).toHaveCount(1);
  await shot(page, 'channel-live', info.project.name);
  state.events = [];
  await button(page, 'Stop Planner').click();
  await expect(page.getByText('Planner is answering')).toHaveCount(0);
  expect(state.calls).toEqual(['POST /c1/mentions/m1/cancel']);
});

test('an agent that acts as the reader asks the reader', async ({page}, info) => {
  const state = await fixture(page, {role: 'member', messages: [person(1, ME, '@Planner go'), agent(2, 'Planner', '@Order Desk the orders', 'm1')],
    mentions: [mention('m1', 'Planner', 'done'), mention('m2', 'Order Desk', 'awaiting_confirm', {message_id: 'a2', depth: 1, handed_off_by: 'Planner'})]});
  await page.goto('index.html#/channels/c1');
  const card = page.locator('.wsChannelConfirm');
  await expect(card).toContainText('Let Order Desk act as you?');
  await expect(card).toContainText('Planner handed your request on to Order Desk.');
  await expect(card).toContainText('All 2 members see its answer.');
  await expect(card).toContainText('@Order Desk the orders');
  await shot(page, 'channel-confirm', info.project.name);
  await button(page, 'Don’t run').click();
  await expect(card).toHaveCount(0);
  await expect(page.getByText('You did not let Order Desk run')).toBeVisible();
  expect(state.calls).toEqual(['POST /c1/mentions/m2/confirm {"run":false}']);
});

test('the owner adds and removes people and agents, and makes a link', async ({page}, info) => {
  const state = await fixture(page);
  await page.goto('index.html#/channels/c1');
  // The people as avatars, the agents apart from them.
  await expect(button(page, 'People: Me, Ben Carter')).toBeVisible();
  await expect(page.locator('.wsHead cq-avatar-group cq-avatar')).toHaveCount(2);
  await shot(page, 'channel-head', info.project.name);
  await button(page, 'Agents: Planner').click();
  await expect(page.locator('[id$="--agentsTitle"]')).toBeInViewport();
  await page.keyboard.press('Escape');
  await button(page, /^People:/).click();
  const dialog = page.locator('.wsPeopleDialog');
  await dialog.getByRole('combobox', {name: 'Add a person'}).click();
  await page.keyboard.type('carl');
  await expect(page.getByRole('option', {name: /Ben Carter/})).toHaveCount(0);
  await page.getByRole('option', {name: /Carla Diaz/}).click();
  await expect(button(page, 'Remove Carla Diaz')).toBeVisible();
  await dialog.getByRole('combobox', {name: 'Add an agent'}).click();
  await expect(page.getByRole('option', {name: /Planner/})).toHaveCount(0);
  await page.getByRole('option', {name: /Writer/}).click();
  await expect(button(page, 'Remove Writer')).toBeVisible();
  await button(page, 'Remove Ben Carter').click();
  await page.locator('cq-alert-dialog').filter({hasText: 'Remove Ben Carter?'}).getByRole('button', {name: 'Remove', exact: true}).click();
  await expect(button(page, 'Remove Ben Carter')).toHaveCount(0);
  await button(page, 'Create a link').click();
  await expect(page.getByRole('textbox', {name: 'Invite link'})).toHaveValue(/\/workspace\/(index\.html)?#\/join\/good$/);
  if (SHOTS) await page.waitForTimeout(500);
  await shot(page, 'channel-people', info.project.name);
  expect(state.calls).toEqual(['POST /c1/members {"principal":"carla@example.org"}', 'POST /c1/agents {"name":"Writer"}', `DELETE /c1/members/${encodeURIComponent(BEN)}`, 'POST /c1/invite']);
});

test('an invite link joins; an old one says so', async ({page}) => {
  await fixture(page);
  await page.goto('index.html#/join/good');
  await expect(page).toHaveURL(/#\/channels\/c1$/);
  await expect(thread(page)).toContainText('Hello');
  await page.goto('index.html#/join/old');
  await expect(error(page)).toContainText('This invite link does not work any more.');
  await expect(page).toHaveURL(/#\/channels$/);
});

test('a new channel is named, or joined by a pasted link', async ({page}) => {
  const state = await fixture(page);
  await page.goto('index.html#/channels');
  await list(page);
  await button(page, 'New channel').click();
  const name = page.getByRole('textbox', {name: 'Name', exact: true}).first();
  await button(page, 'Create').click();
  await expect(page.getByText('Use a name of 1 to 120 characters on one line.')).toBeVisible();
  await name.fill('https://app.example/chat#/join/good');
  await button(page, 'Create').click();
  await expect(page).toHaveURL(/#\/channels\/c1$/);
  expect(state.calls).toEqual(['POST /join {"token":"good"}']);
});

test('who is removed is told and sees nothing more', async ({page}) => {
  await fixture(page, {role: 'member', stream: 404});
  await page.goto('index.html#/channels/c1');
  await expect(page.getByText('You are no longer a member of this channel.')).toBeVisible();
  await expect(page).toHaveURL(/#\/channels$/);
  await expect(field(page)).toHaveCount(0);
});

test('without the feature there is no way in', async ({page}) => {
  await fixture(page, {on: false});
  await page.goto('index.html#/channels');
  await expect(page.getByText('Channels are not available')).toBeVisible();
  await expect(button(page, 'New channel')).toHaveCount(0);
});

test('the search finds channels too, and the list can be put away beside a channel', async ({page}, info) => {
  await fixture(page);
  await page.goto('index.html#/channels/c1');
  await expect(thread(page)).toContainText('Hello');
  const rows = await list(page);
  await button(page, 'Search conversations').click();
  const search = page.getByRole('searchbox', {name: 'Search conversations'});
  await search.fill('older');
  await expect(button(page, /^Release/)).toHaveCount(0);
  await expect(rows.getByText('Older question')).toBeVisible();
  await search.fill('rele');
  await expect(button(page, /^Release/)).toBeVisible();
  await expect(rows.getByText('Older question')).toHaveCount(0);
  await expect(rows.getByText('No matching conversations.')).toBeHidden();
  await search.fill('');
  await page.keyboard.press('Escape');
  await button(page, 'Channels, open').click();
  await expect(button(page, /^Release/)).toHaveCount(0);
  if (info.project.name === 'phone') return;
  // Over a small window the list lies on the channel: there the rail puts it away.
  await button(page, 'Hide the list').click();
  await expect(rows).toBeHidden();
  await expect(thread(page)).toContainText('Hello');
});

test('coming back to the conversations opens the channel that was read last', async ({page}) => {
  await fixture(page);
  await page.goto('index.html#/channels/c1');
  await expect(thread(page)).toContainText('Hello');
  await button(page, 'Memory').click();
  await expect(page).toHaveURL(/#\/memory$/);
  await button(page, /^Conversations/).first().click();
  await expect(page).toHaveURL(/#\/channels\/c1$/);
  await expect(thread(page)).toContainText('Hello');
});
