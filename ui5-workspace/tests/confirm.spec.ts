import {test, expect, type Page} from '@playwright/test';

// The backend is a fake: the shapes follow agents/connectors/confirm_cards.py and confirm_routes.py.
const SHOTS = process.env.SHOTS || '';
const shot = async (page: Page, name: string, project: string) => { if (SHOTS) await page.screenshot({path: `${SHOTS}/${name}-${project}.png`, scale: 'css'}); };
const BODY = 'Hi Anna,\n\n<b>not bold</b> and *not a list*\n\nKind regards';
const mail = (more: any = {}) => ({id: 'card-1', connector: {id: 'c1', name: 'Work mail', type: 'outlook_mail', kind: 'personal'}, connector_type: 'outlook_mail',
  action: 'mail_send', title: 'Send mail', account: 'me@example.test', fields: [{label: 'To', value: ['anna@example.test', 'ben@example.test']}, {label: 'Subject', value: 'Order 4711'}],
  body: BODY, status: 'pending', outcome: null, created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 1800000).toISOString(), decided_at: null, digest: 'd1', ...more});
const sent = {status: 'done', outcome: {code: 'sent', message: 'Sent.'}};
type Reply = {status?: number; json?: any; abort?: boolean};

async function fixture(page: Page, cards: any[], decide: (body: any, state: any) => Reply | Promise<Reply> = () => ({json: {}})) {
  const state = {cards, posts: [] as {path: string; body: any}[], reads: 0,
    chat: {id: 'conversation-1', title: 'Test', agent_ref: null, model: null, status: 'idle', access: 'basic', usage: {}, messages: [] as any[]}};
  const stored = () => [{id: 'u1', role: 'user', content: 'Send it', parts: [], files: []},
    {id: 'a1', role: 'assistant', status: 'done', content: 'Please check the request.', files: [], parts: state.cards.map(c => ({type: 'confirm', id: c?.id || 'gone', card: c}))}];
  if (cards.length) state.chat.messages = stored();
  await page.route('**/admin/api/**', route => route.fulfill({status: 403, json: {detail: 'Admin scope required'}}));
  await page.route('**/chat/api/**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname, method = req.method();
    if (path.includes('/confirmations/')) {
      const at = state.cards.findIndex(c => c.id === path.split('/').at(-1));
      if (method === 'GET') { state.reads++; return route.fulfill({json: state.cards[at]}); }
      state.posts.push({path, body: req.postDataJSON()});
      const reply = await decide(req.postDataJSON(), state);
      if (reply.abort) return route.abort('connectionreset');
      if (!reply.status) state.cards[at] = {...state.cards[at], ...reply.json};
      return route.fulfill({status: reply.status || 200, json: reply.status ? reply.json : state.cards[at]});
    }
    if (path.endsWith('/me')) return route.fulfill({json: {principal: 'test-user', developer: false, models: [], limits: {max_files: 5, max_file_bytes: 1000000}}});
    if (path.endsWith('/catalog')) return route.fulfill({json: {agents: [], skills: []}});
    if (path.includes('/my/')) return route.fulfill({json: []});
    if (path.endsWith('/context')) return route.fulfill({json: {agent: {name: 'Orchestrator'}, access: 'basic', model: {id: '', context_window: null}, instructions: {visible: false, text: null, skills: []}, history: {turns: 1, messages: 2, estimated_tokens: 1, attachments: []}, tools: [], usage: {}}});
    if (path.endsWith('/messages')) {
      state.cards = [mail()]; state.chat.messages = stored();
      const event = (type: string, data: any) => `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
      return route.fulfill({contentType: 'text/event-stream', body: event('start', {user_message_id: 'u1', assistant_message_id: 'a1', files: []})
        + event('confirm', mail()) + event('text', {delta: 'Please check the request.'}) + event('confirm', mail()) + event('done', {status: 'done'})});
    }
    if (path.endsWith('/conversations')) return route.fulfill({json: method === 'POST' ? state.chat : [state.chat]});
    if (state.chat.messages.length) state.chat.messages = stored();
    return route.fulfill({json: state.chat});
  });
  return state;
}
const card = (page: Page) => page.locator('cq-card.wsConfirm');
const button = (page: Page, name: string) => card(page).getByRole('button', {name, exact: true});
const status = (page: Page) => card(page).locator('.wsConfirmState');
const open = (page: Page) => page.goto('index.html#/chat/conversation-1');

test('a request arrives with the answer, once, and is sent once', async ({page}, info) => {
  let release = () => {};
  const held = new Promise<void>(resolve => { release = resolve; });
  const state = await fixture(page, [], async () => { await held; return {json: sent}; });
  await page.goto('index.html');
  await page.getByRole('textbox', {name: 'Message', exact: true}).fill('Send it');
  await page.locator('cq-prompt-input').getByRole('button', {name: 'Send', exact: true}).click();
  await expect(card(page)).toHaveCount(1);
  await expect(card(page)).toContainText('anna@example.test, ben@example.test');
  await expect(card(page)).toContainText('me@example.test');
  await expect(status(page)).toContainText('Nothing has been done yet.');
  expect(state.posts).toEqual([]);
  // Text, not markup.
  await expect(card(page).getByText('<b>not bold</b> and *not a list*')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await shot(page, 'confirm-pending', info.project.name);
  await button(page, 'Send').dblclick();
  await expect(status(page)).toHaveText('Sending…');
  await expect(button(page, 'Send')).toBeDisabled();
  await expect(button(page, 'Don’t send')).toBeDisabled();
  release();
  await expect(status(page)).toHaveText('Sent.');
  await expect(status(page)).toBeFocused();
  await expect(card(page).getByRole('button')).toHaveCount(0);
  expect(state.posts).toEqual([{path: '/chat/api/conversations/conversation-1/confirmations/card-1', body: {decision: 'confirm', digest: 'd1'}}]);
  await shot(page, 'confirm-sent', info.project.name);
  await page.reload();
  await expect(status(page)).toHaveText('Sent.');
});

test('the buttons name the action, and neither has the focus or the emphasis', async ({page}) => {
  const state = await fixture(page, [mail({action: 'calendar_cancel_event', title: 'Cancel meeting', body: ''})],
    () => ({json: {status: 'declined', outcome: {code: 'declined', message: 'Not cancelled: you kept the meeting.'}}}));
  await open(page);
  await expect(button(page, 'Cancel meeting')).toBeVisible();
  await expect(card(page).locator('cq-scroll-area')).toBeHidden();
  for (const b of await card(page).locator('cq-button').all()) await expect(b).toHaveAttribute('variant', 'outline');
  expect(await page.evaluate(() => !!document.activeElement?.closest('.wsConfirm'))).toBe(false);
  await button(page, 'Keep the meeting').click();
  await expect(status(page)).toHaveText('Not cancelled: you kept the meeting.');
  expect(state.posts[0].body).toEqual({decision: 'decline', digest: 'd1'});
});

test('decided elsewhere: the server\'s text, and the card as it is now', async ({page}, info) => {
  await fixture(page, [mail()], (_body, state) => { state.cards[0] = mail(sent); return {status: 409, json: {detail: 'This request was already decided.'}}; });
  await open(page);
  await button(page, 'Send').click();
  await expect(card(page).locator('cq-alert').filter({visible: true})).toContainText('This request was already decided.');
  await expect(status(page)).toHaveText('Sent.');
  await expect(card(page).getByRole('button')).toHaveCount(0);
  await shot(page, 'confirm-409', info.project.name);
});

test('a decision without an answer is looked up before it is offered again', async ({page}) => {
  let arrived = false;
  const state = await fixture(page, [mail()], (_body, s) => { if (arrived) s.cards[0] = mail(sent); return {abort: true}; });
  await open(page);
  await button(page, 'Send').click();
  await expect(card(page).locator('cq-alert').filter({visible: true})).toContainText('Your decision could not be sent. Try again.');
  await expect(button(page, 'Send')).toBeEnabled();
  arrived = true;
  await button(page, 'Send').click();
  await expect(status(page)).toHaveText('Sent.');
  await expect(card(page).locator('cq-alert').filter({visible: true})).toHaveCount(0);
  expect(state.posts.length).toBe(2);
});

test('a refusal stays on the card and does not end the session or the editing rights', async ({page}) => {
  await fixture(page, [mail()], () => ({status: 403, json: {detail: 'A signed-in user is required'}}));
  await open(page);
  await button(page, 'Send').click();
  await expect(card(page).locator('cq-alert').filter({visible: true})).toContainText('A signed-in user is required');
  await expect(button(page, 'Send')).toBeEnabled();
});

test('a request expires while it is looked at', async ({page}) => {
  const state = await fixture(page, [mail({expires_at: new Date(Date.now() + 5000).toISOString()})]);
  await open(page);
  await expect(button(page, 'Send')).toBeVisible();
  await expect(status(page)).toContainText('Expired', {timeout: 10000});
  await expect(card(page).getByRole('button')).toHaveCount(0);
  expect(state.posts).toEqual([]);
});

test('what is being sent from elsewhere gets its outcome without a reload', async ({page}) => {
  const state = await fixture(page, [mail({status: 'sending'})]);
  await open(page);
  await expect(status(page)).toHaveText('Sending…');
  await expect(card(page).getByRole('button')).toHaveCount(0);
  state.cards[0] = mail({status: 'unknown', outcome: {code: 'outcome_unknown', message: 'The outcome is unknown: check before you try again.'}});
  await expect(status(page)).toHaveText('The outcome is unknown: check before you try again.', {timeout: 10000});
  const reads = state.reads;
  await page.waitForTimeout(3500);
  expect(state.reads).toBe(reads);
});

test('failed, shared, unknown, hidden characters, and a request that is gone', async ({page}, info) => {
  await fixture(page, [
    mail({id: 'card-1', status: 'failed', outcome: {code: 'draft_changed', message: 'Not sent: the draft changed since this card was made.'}}),
    mail({id: 'card-2', action: 'run_tool', title: 'Run create_ticket', account: null, connector: {id: 'c2', name: 'Tickets', type: 'mcp', kind: 'shared'}, fields: [{label: 'urgent', value: true}, {label: 'note', value: null}, {label: 'to', value: 'a\u202Eb'}], body: 'Line\n'.repeat(60)}),
    mail({id: 'card-3', action: 'unknown', title: 'Request'}), null]);
  await open(page);
  await expect(card(page)).toHaveCount(3);
  const failed = card(page).nth(0).locator('.wsConfirmState cq-text');
  await expect(failed).toHaveText('Not sent: the draft changed since this card was made.');
  expect(await card(page).nth(1).locator('.wsConfirmState cq-text').evaluate(e => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  const tool = card(page).nth(1);
  await expect(tool).toContainText('Shared access (not your account)');
  await expect(tool).toContainText('a[U+202E]b');
  await expect(tool).toContainText('Yes');
  await expect(tool.getByRole('button', {name: 'Run', exact: true})).toBeVisible();
  // A long text scrolls in its own box, with the keyboard too.
  const box = tool.getByRole('region');
  expect((await box.boundingBox())!.height).toBeLessThanOrEqual(260);
  await box.focus(); await page.keyboard.press('End');
  await expect.poll(() => box.evaluate(e => e.scrollTop)).toBeGreaterThan(0);
  await expect(card(page).nth(2)).toContainText('This request cannot be confirmed.');
  await expect(card(page).nth(2).getByRole('button')).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await tool.getByRole('button', {name: 'Run', exact: true}).scrollIntoViewIfNeeded();
  await shot(page, 'confirm-mixed', info.project.name);
});
