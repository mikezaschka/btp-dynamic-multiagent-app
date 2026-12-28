import {test, expect, type Page} from '@playwright/test';

// Screenshots for the visual review; SHOTS=<folder> writes them.
const SHOTS = process.env.SHOTS || '';
/** Sends what is written: with the keyboard where there is one; with a finger Enter is a new line, and the button sends. */
async function send(page: Page) {
  if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) await page.locator('cq-prompt-input').getByRole('button', {name: 'Send', exact: true}).click();
  else await page.getByRole('textbox', {name: 'Message', exact: true}).press('Enter');
}
async function shot(page: Page, name: string, project: string) {
  if (SHOTS) await page.screenshot({path: `${SHOTS}/${name}-${project}.png`, scale: 'css'});
}
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const narrow = (page: Page) => page.viewportSize()!.width <= 640;
async function menu(page: Page, trigger: string, item: string) {
  await page.getByRole('button', {name: trigger, exact: true}).click();
  await page.getByRole('menuitem', {name: item, exact: true}).click();
}

async function fixture(page: Page, admin = false) {
  const requests: {path: string; method: string; body: any}[] = [];
  const saved: any[] = [];
  let stateExcluded = false;
  let chat: any = {id: 'conversation-1', title: 'Test conversation', agent_ref: null, agent_name: 'Orchestrator', model: null, status: 'idle', access: 'basic', messages: [], usage: {}};
  const shared = {id: 7, name: 'Shared helper', description: 'Available to everyone', instructions: 'ADMIN SECRET', skills: [], peers: [], model_name: null, enabled: true, expose_chat: true, expose_api: true, api_slug: 'helper', run_as_principal: 'service-user', run_prompt: 'Keep this', run_timeout_seconds: 900, mcp_servers: [{url: 'builtin:sapnotes', auth_mode: 'none'}], tier: 'basic'};
  await page.route('**/admin/api/**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname, method = req.method();
    requests.push({path, method, body: req.postDataJSON()});
    if (!admin) return route.fulfill({status: 403, json: {detail: 'Admin scope required'}});
    if (path.endsWith('/whoami')) return route.fulfill({json: {principal: 'admin'}});
    if (path.endsWith('/skills')) return route.fulfill({json: []});
    if (method === 'PUT') return route.fulfill({json: {...shared, ...req.postDataJSON()}});
    return route.fulfill({json: path.endsWith('/agents') ? [shared] : shared});
  });
  await page.route('**/chat/api/**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname, method = req.method();
    requests.push({path, method, body: req.headers()['content-type']?.includes('json') ? req.postDataJSON() : undefined});
    if (path.endsWith('/me')) return route.fulfill({json: {principal: 'test-user', developer: admin, models: [{id: 'claude-code:sonnet', label: 'Sonnet'}], limits: {max_files: 5, max_file_bytes: 1000000, media_types: ['text/plain']}}});
    if (path.endsWith('/catalog')) return route.fulfill({json: {agents: [{name: shared.name, description: shared.description, ref: 'admin:Shared helper', tier: 'basic', readonly: true, source: 'admin'}], skills: [], tool_sources: []}});
    if (path.endsWith('/my/skills')) return route.fulfill({json: []});
    if (path.includes('/my/agents')) {
      if (method === 'POST') { saved.push({...req.postDataJSON(), id: 'mine-1', ref: 'mine:mine-1', tier: 'basic'}); return route.fulfill({status: 201, json: saved[0]}); }
      if (method === 'PUT') { Object.assign(saved[0], req.postDataJSON()); return route.fulfill({json: saved[0]}); }
      if (method === 'DELETE') { saved.length = 0; return route.fulfill({status: 204}); }
      return route.fulfill({json: path.endsWith('/agents') ? saved : saved[0]});
    }
    if (path.endsWith('/context')) return route.fulfill({json: {agent: {name: 'Orchestrator'}, access: 'basic', model: {id: 'claude-code:sonnet', context_window: 200000}, instructions: {visible: false, text: null, skills: []}, history: {turns: 2, messages: 4, estimated_tokens: 2000, measured_tokens: 1800, attachments: [{file_id: 'f1', name: 'notes.txt', media_type: 'text/plain', excluded: stateExcluded}]}, tools: [{kind: 'connector', name: 'lookup'}], usage: {input_tokens: 10, output_tokens: 20}}});
    if (path.endsWith('/context/attachments/f1')) { stateExcluded = req.postDataJSON().excluded; return route.fulfill({json: {file_id: 'f1', excluded: stateExcluded}}); }
    if (path.endsWith('/files/f1/preview')) return route.fulfill({json: {kind: 'text', name: 'notes.txt', text: 'Preview contents', language: 'text'}});
    if (path.endsWith('/messages')) {
      chat.messages = [{id: 'u1', role: 'user', content: 'Hello', parts: [], files: []}, {id: 'a1', role: 'assistant', content: 'Hello from the stream.', parts: [{type: 'tool', id: 't1', name: 'lookup', status: 'done', args: {}, output: 'Found it'}], files: []}];
      return route.fulfill({contentType: 'text/event-stream', body: 'event: start\ndata: {"user_message_id":"u1","assistant_message_id":"a1","files":[]}\n\nevent: tool\ndata: {"id":"t1","name":"lookup","status":"running","args":{}}\n\nevent: text\ndata: {"delta":"Hello from the stream."}\n\nevent: tool\ndata: {"id":"t1","name":"lookup","status":"done","output":"Found it"}\n\nevent: done\ndata: {"status":"done"}\n\n'});
    }
    if (path.endsWith('/conversations')) return route.fulfill({json: method === 'POST' ? chat : [chat]});
    if (method === 'PATCH') Object.assign(chat, req.postDataJSON());
    return route.fulfill({json: chat});
  });
  return {requests, saved, chat};
}

test('personal agent CRUD uses only personal endpoints; no horizontal overflow', async ({page}, info) => {
  const state = await fixture(page);
  await page.goto('index.html#/agents/mine');
  await expect(page.getByText('No agents of your own yet', {exact: true})).toBeVisible();
  await shot(page, 'agents-empty', info.project.name);
  await page.getByRole('button', {name: 'New agent', exact: true}).first().click();
  await page.getByRole('textbox', {name: 'Name', exact: true}).fill('My helper');
  await page.getByRole('textbox', {name: 'Instructions', exact: true}).fill('Answer clearly.');
  await shot(page, 'editor', info.project.name);
  await page.getByRole('button', {name: 'Save agent', exact: true}).click();
  await expect(page.getByText('Agent saved.', {exact: true})).toBeVisible();
  await expect(page.locator('cq-heading').filter({hasText: /^My helper$/})).toBeVisible();
  expect(state.saved[0].instructions).toBe('Answer clearly.');
  await page.getByRole('textbox', {name: 'Description', exact: true}).fill('Updated description');
  await page.getByRole('button', {name: 'Save agent', exact: true}).click();
  await expect.poll(() => state.saved[0].description).toBe('Updated description');
  expect(state.requests.filter(r => r.path.startsWith('/admin/api/') && r.path !== '/admin/api/whoami')).toEqual([]);
  expect(await noOverflow(page)).toBe(true);
  await page.getByRole('button', {name: 'Back to all agents', exact: true}).click();
  await expect(page.locator('cq-item.wsAgentCard')).toContainText('My helper');
  await shot(page, 'agents', info.project.name);
  await menu(page, 'More for My helper', 'Delete');
  await page.getByRole('button', {name: 'Delete', exact: true}).click();
  await expect.poll(() => state.saved.length).toBe(0);
});

test('saving a personal agent keeps the connectors it is limited to', async ({page}) => {
  const state = await fixture(page);
  state.saved.push({id: 'mine-1', ref: 'mine:mine-1', name: 'My helper', description: '', instructions: 'Answer.', skills: [], consults: [], tools: [], connectors: ['c1'], model: null, deep: false, tier: 'basic'});
  await page.goto('index.html#/agents/mine');
  await page.locator('cq-item.wsAgentCard').filter({hasText: 'My helper'}).click();
  await page.getByRole('textbox', {name: 'Description', exact: true}).fill('Changed');
  await page.getByRole('button', {name: 'Save agent', exact: true}).click();
  await expect.poll(() => state.saved[0].description).toBe('Changed');
  expect(state.requests.find(r => r.method === 'PUT')?.body.connectors).toEqual(['c1']);
});

test('shared catalog is read only and never loads admin configuration for a user', async ({page}) => {
  const state = await fixture(page);
  await page.goto('index.html#/agents/shared');
  await page.getByText('Shared helper', {exact: true}).first().click();
  await expect(page.locator('cq-heading').filter({hasText: /^Shared helper$/})).toBeVisible();
  await expect(page.getByRole('textbox', {name: 'Instructions', exact: true})).not.toBeVisible();
  await expect(page.getByRole('button', {name: 'Save agent', exact: true})).not.toBeVisible();
  await expect(page.getByText('ADMIN SECRET', {exact: true})).not.toBeVisible();
  expect(state.requests.filter(r => r.path.startsWith('/admin/api/') && r.path !== '/admin/api/whoami')).toEqual([]);
  await page.getByRole('button', {name: 'Start chat', exact: true}).click();
  await expect(page.locator('cq-chip.wsAgentChip')).toContainText('Shared helper');
  await page.getByRole('textbox', {name: 'Message', exact: true}).fill('Hello');
  await send(page);
  await expect.poll(() => state.requests.find(r => r.method === 'POST' && r.path === '/chat/api/conversations')?.body.agent_ref).toBe('admin:Shared helper');
});

test('administrator edits shared agent through the admin API', async ({page}) => {
  const state = await fixture(page, true);
  await page.goto('index.html#/agents/shared/7');
  await page.getByRole('textbox', {name: 'Description', exact: true}).fill('Admin updated');
  await page.getByRole('button', {name: 'Save agent', exact: true}).click();
  await expect.poll(() => state.requests.find(r => r.method === 'PUT' && r.path === '/admin/api/agents/7')?.body.description).toBe('Admin updated');
  const body = state.requests.find(r => r.method === 'PUT')!.body;
  expect(body.expose_api).toBe(true); expect(body.run_prompt).toBe('Keep this'); expect(body.run_timeout_seconds).toBe(900);
  expect(body.mcp_servers).toEqual([{url: 'builtin:sapnotes', auth_mode: 'none'}]);
});

test('chat streams a response, shows its steps and restores persisted messages', async ({page}, info) => {
  await fixture(page);
  await page.goto('index.html');
  await expect(page.locator('cq-heading.wsGreeting')).toContainText("What's next?");
  await shot(page, 'home', info.project.name);
  await page.getByRole('textbox', {name: 'Message'}).fill('Hello');
  await send(page);
  await expect(page.getByText('Hello from the stream.', {exact: true})).toBeVisible();
  await page.reload();
  await expect(page.getByText('Hello from the stream.', {exact: true})).toBeVisible();
  await page.getByRole('button', {name: 'Steps of this answer', exact: true}).click();
  await expect(page.locator('cq-plan-step')).toHaveCount(1);
  await expect(page.getByText('Steps (1)', {exact: true})).toBeVisible();
  expect(await noOverflow(page)).toBe(true);
});

test('unsaved changes guard protects navigation', async ({page}) => {
  await fixture(page);
  await page.goto('index.html#/agents/mine/new');
  await page.getByRole('textbox', {name: 'Name', exact: true}).fill('Unsaved');
  await page.getByRole('button', {name: 'Conversations', exact: true}).click();
  await expect(page.getByRole('heading', {name: 'Discard changes?', exact: true})).toBeVisible();
  await page.getByRole('button', {name: 'Cancel', exact: true}).click();
  await expect(page.getByRole('textbox', {name: 'Name', exact: true})).toHaveValue('Unsaved');
});

test('phone composer stays visible in a short viewport', async ({page, isMobile}, info) => {
  test.skip(!isMobile, 'Phone/tablet viewport check');
  await fixture(page);
  await page.setViewportSize({width: 360, height: 500});
  await page.goto('index.html');
  const prompt = page.getByRole('textbox', {name: 'Message', exact: true});
  await expect(prompt).toBeVisible();
  await prompt.fill('Keyboard-sized viewport');
  const box = await prompt.boundingBox();
  expect(box!.y).toBeGreaterThan(0);
  expect(box!.y + box!.height).toBeLessThan(500);
  expect(await noOverflow(page)).toBe(true);
  await shot(page, 'short', info.project.name);
});

test('rename and context inclusion use the existing conversation APIs', async ({page}, info) => {
  const state = await fixture(page);
  await page.goto('index.html#/chat/conversation-1');
  await menu(page, 'Conversation actions', 'Rename');
  await page.getByRole('textbox', {name: 'Title', exact: true}).fill('Renamed conversation');
  await page.getByRole('button', {name: 'Save title', exact: true}).click();
  await expect.poll(() => state.chat.title).toBe('Renamed conversation');
  await menu(page, 'Conversation actions', 'Context');
  await expect(page.getByText('Instructions are hidden for this agent.', {exact: true})).toBeVisible();
  await shot(page, 'context', info.project.name);
  const include = page.getByRole('switch', {name: 'Include notes.txt', exact: true});
  await expect(include).toBeChecked();
  await include.click();
  await expect.poll(() => state.requests.find(r => r.path.endsWith('/context/attachments/f1'))?.body.excluded).toBe(true);
  await expect(include).not.toBeChecked();
});

test('reconnect replays without duplicating text and restores usage and files', async ({page}, info) => {
  const state = await fixture(page);
  state.chat.status = 'running';
  state.chat.messages = [{id: 'u1', role: 'user', content: 'Hello'}, {id: 'a1', role: 'assistant', content: 'Partial', parts: []}];
  await page.route('**/chat/api/conversations/conversation-1/stream', async route => {
    state.chat.status = 'idle';
    state.chat.messages[1] = {id: 'a1', role: 'assistant', content: 'Recovered answer', parts: [{type: 'usage', model: 'claude-code:sonnet', input_tokens: 10, output_tokens: 20, total_tokens: 30, duration_ms: 2300, requests: 1}, {type: 'file', file_id: 'f1', name: 'notes.txt', media_type: 'text/plain', size: 2048}]};
    await route.fulfill({contentType: 'text/event-stream', body: 'event: start\ndata: {"user_message_id":"u1","assistant_message_id":"a1","files":[]}\n\nevent: text\ndata: {"delta":"Recovered answer"}\n\nevent: usage\ndata: {"model":"claude-code:sonnet","input_tokens":10,"output_tokens":20,"total_tokens":30,"duration_ms":2300,"requests":1}\n\nevent: file\ndata: {"file_id":"f1","name":"notes.txt","media_type":"text/plain","size":2048}\n\nevent: done\ndata: {"status":"done"}\n\n'});
  });
  await page.goto('index.html#/chat/conversation-1');
  await expect(page.getByText('Recovered answer', {exact: true})).toHaveCount(1);
  await expect(page.getByText('Worked for 2s', {exact: true})).toBeVisible();
  await page.getByRole('button', {name: 'Steps of this answer', exact: true}).click();
  await expect(page.getByText('10 tokens', {exact: true})).toBeVisible();
  await expect(page.getByText('20 tokens', {exact: true})).toBeVisible();
  await page.getByRole('button', {name: 'Close the details', exact: true}).click();
  const card = page.locator('cq-item.wsFileCard');
  await card.getByRole('button').first().click();
  await expect(page.frameLocator('iframe').getByText('Preview contents', {exact: true})).toBeVisible();
  await shot(page, 'artifact', info.project.name);
  await page.locator('cq-artifact').getByRole('button').last().click();
  await expect(page.locator('cq-artifact')).not.toBeVisible();
  await expect.poll(() => card.evaluate(el => el === document.activeElement || el.contains(document.activeElement))).toBe(true);
  void (await card.evaluate(el => el === document.activeElement || el.contains(document.activeElement)));
  expect(await noOverflow(page)).toBe(true);
});

test('composer attachments can be removed before sending', async ({page}, info) => {
  await fixture(page);
  await page.goto('index.html');
  await expect(page.getByRole('textbox', {name: 'Message', exact: true})).toBeEditable();
  const choosing = page.waitForEvent('filechooser');
  await menu(page, 'Add', 'Attach files');
  await (await choosing).setFiles({name: 'draft.txt', mimeType: 'text/plain', buffer: Buffer.from('draft')});
  await expect(page.getByRole('button', {name: 'Remove draft.txt', exact: true})).toBeVisible();
  await shot(page, 'attachment', info.project.name);
  await page.getByRole('button', {name: 'Remove draft.txt', exact: true}).click();
  await expect(page.getByRole('button', {name: 'Remove draft.txt', exact: true})).toHaveCount(0);
});

test('server search and older conversations use q and before', async ({page}, info) => {
  await fixture(page);
  const urls: URL[] = [];
  await page.route('**/chat/api/conversations?*', async route => {
    const url = new URL(route.request().url()); urls.push(url);
    const rows = url.searchParams.get('q') ? [{id: 'found', title: 'Search result', updated_at: '2026-01-01T00:00:00Z'}] : url.searchParams.get('before') ? [{id: 'older', title: 'Older conversation'}] : Array.from({length: 50}, (_, i) => ({id: `c${i}`, title: `Conversation ${i}`, updated_at: '2026-01-02T00:00:00Z'}));
    await route.fulfill({json: rows});
  });
  await page.goto('index.html');
  await expect(page.getByRole('textbox', {name: 'Message', exact: true})).toBeEditable();
  const list = page.locator('.wsList');
  if (!await list.isVisible()) await page.getByRole('button', {name: 'Conversations list', exact: true}).click();
  await expect(page.getByText('Conversation 0', {exact: true})).toBeVisible();
  await shot(page, 'list', info.project.name);
  await page.getByRole('button', {name: 'Load older conversations', exact: true}).click();
  await expect.poll(() => urls.some(u => u.searchParams.get('before') === '2026-01-02T00:00:00Z')).toBe(true);
  await page.getByRole('button', {name: 'Search conversations', exact: true}).click();
  await page.getByRole('searchbox', {name: 'Search conversations'}).fill('needle');
  await expect(page.getByText('Search result', {exact: true})).toBeVisible();
  expect(urls.at(-1)!.searchParams.get('q')).toBe('needle');
});

test('the model menu patches the conversation; advanced tools stay with developers', async ({page}) => {
  const state = await fixture(page);
  await page.goto('index.html#/chat/conversation-1');
  await page.getByRole('button', {name: 'Add', exact: true}).click();
  await expect(page.getByRole('menuitem', {name: 'Attach files', exact: true})).toBeVisible();
  await expect(page.getByRole('menuitemcheckbox', {name: 'Advanced tools'})).toHaveCount(0);
  await page.keyboard.press('Escape');
  await menu(page, 'Model: Default model', 'Sonnet');
  await expect.poll(() => state.requests.find(r => r.method === 'PATCH')?.body.model).toBe('claude-code:sonnet');
  await expect(page.getByRole('button', {name: 'Model: Sonnet', exact: true})).toBeVisible();
});

test('a developer switches advanced tools on from the composer', async ({page}) => {
  const state = await fixture(page, true);
  await page.goto('index.html#/chat/conversation-1');
  await page.getByRole('button', {name: 'Add', exact: true}).click();
  await page.getByRole('menuitemcheckbox', {name: 'Advanced tools'}).click();
  await expect.poll(() => state.requests.find(r => r.method === 'PATCH')?.body.access).toBe('advanced');
  await expect(page.locator('cq-chip.wsAdvancedChip')).toBeVisible();
});

test('a refused send preserves the draft', async ({page}) => {
  await fixture(page);
  await page.route('**/chat/api/conversations/conversation-1/messages', route => route.fulfill({status: 422, json: {detail: 'Model unavailable'}}));
  await page.goto('index.html#/chat/conversation-1');
  const prompt = page.getByRole('textbox', {name: 'Message', exact: true});
  await expect(prompt).toBeEditable();
  await prompt.fill('Keep this draft'); await send(page);
  await expect(page.getByText('Model unavailable', {exact: true})).toBeVisible();
  await expect(prompt).toHaveValue('Keep this draft');
});

test('stop uses cancellation, without submitting another turn', async ({page}, info) => {
  const state = await fixture(page);
  state.chat.status = 'running';
  state.chat.messages = [{id: 'u1', role: 'user', content: 'Long task'}, {id: 'a1', role: 'assistant', content: '', status: 'running', parts: []}];
  await page.route('**/conversations/conversation-1/stream', route => route.fulfill({contentType: 'text/event-stream', body: 'event: start\ndata: {"user_message_id":"u1","assistant_message_id":"a1"}\n\nevent: tool\ndata: {"id":"t1","name":"lookup","status":"done","args":{}}\n\nevent: agent\ndata: {"id":"g1","agent":"abap-developer","status":"running","prompt":"Check the class"}\n\n'}));
  let stopped = false;
  await page.route('**/conversations/conversation-1/cancel', route => { stopped = true; state.chat.status = 'idle'; return route.fulfill({json: {canceled: true}}); });
  await page.goto('index.html#/chat/conversation-1');
  await expect(page.getByText('Asked abap-developer', {exact: true})).toBeVisible();
  await shot(page, 'working', info.project.name);
  await page.getByRole('button', {name: 'Stop', exact: true}).click();
  await expect.poll(() => stopped).toBe(true);
  expect(state.requests.filter(r => r.path.endsWith('/messages'))).toEqual([]);
});

test('connector sign-in is offered only for same-origin OAuth URLs', async ({page}) => {
  const state = await fixture(page);
  state.chat.messages = [{id: 'a1', role: 'assistant', content: '', parts: [{type: 'message', text: '[Sign in](/oauth/login?agent=test)'}]}];
  await page.goto('index.html#/chat/conversation-1');
  await expect(page.getByRole('button', {name: 'Sign in to connector', exact: true})).toBeVisible();
  state.chat.messages[0].parts[0].text = '[Sign in](https://example.invalid/oauth/login?agent=test)';
  await page.reload();
  await expect(page.getByRole('textbox', {name: 'Message', exact: true})).toBeEditable();
  await expect(page.getByRole('button', {name: 'Sign in to connector', exact: true})).toHaveCount(0);
});

test('context meter sits before Send; steps open by keyboard; no overflow', async ({page}, info) => {
  await page.emulateMedia({reducedMotion: 'reduce'});
  const state = await fixture(page);
  state.chat.messages = [
    {id: 'u1', role: 'user', content: 'What can the specialists help me build?', created_at: new Date().toISOString()},
    {id: 'a1', role: 'assistant', content: '## Your specialists\n\nI can help with **ABAP development** and **UI5 applications**.\n\n- Inspect SAP objects and dependencies\n- Build responsive applications\n- Generate documents and reports\n\nChoose an agent in the composer to get started.', parts: [{type: 'agent', id: 'g1', agent: 'abap-developer', status: 'done', prompt: 'List what you can do', output: 'ABAP objects, CDS views and transports.', duration_ms: 4200, usage: {total_tokens: 812}}, {type: 'tool', id: 't1', agent_id: 'g1', name: 'lookup', status: 'done', args: {query: 'specialists'}, output: 'ABAP and UI5 specialists available.', duration_ms: 310}, {type: 'usage', model: 'gpt-5', input_tokens: 1200, output_tokens: 340, total_tokens: 1540, duration_ms: 6400, requests: 2, tool_calls: 1}], files: [{id: 'f1', name: 'specialists.xlsx', media_type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', size: 18432}]}
  ];
  await page.goto('index.html#/chat/conversation-1');
  const meter = page.locator('cq-context-meter');
  await expect(meter).toBeVisible();
  await expect(meter).toHaveAttribute('used', '2000');
  await expect(meter).toHaveAttribute('max', '200000');
  const promptBox = await page.locator('cq-prompt-input').boundingBox();
  const meterBox = await meter.boundingBox();
  const sendBox = await page.getByRole('button', {name: 'Send', exact: true}).boundingBox();
  expect(meterBox!.x).toBeGreaterThan(promptBox!.x);
  expect(meterBox!.y + meterBox!.height).toBeLessThanOrEqual(promptBox!.y + promptBox!.height);
  expect(meterBox!.x + meterBox!.width).toBeLessThanOrEqual(sendBox!.x + 1);
  expect(Math.abs(meterBox!.y + meterBox!.height / 2 - sendBox!.y - sendBox!.height / 2)).toBeLessThan(3);
  await shot(page, 'chat', info.project.name);
  const steps = page.getByRole('button', {name: 'Steps of this answer', exact: true});
  await steps.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('cq-plan-step')).toHaveCount(2);
  const first = page.locator('cq-plan-step').first().getByRole('button').first();
  await first.focus();
  await page.keyboard.press('Enter');
  await expect(first).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByText('List what you can do')).toBeVisible();
  await shot(page, 'steps', info.project.name);
  expect(await noOverflow(page)).toBe(true);
  await page.getByRole('button', {name: 'Close the details', exact: true}).click();
  // Closing gives the focus back a moment later: a key pressed before that would go to the opener.
  await expect(steps).toBeFocused();
  await page.getByRole('button', {name: /^Estimated conversation context/}).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Instructions are hidden for this agent.', {exact: true})).toBeVisible();
  await page.getByRole('button', {name: 'Close the details', exact: true}).click();
  await page.route('**/chat/api/conversations/conversation-1/context', route => route.fulfill({json: {model: {}, history: {estimated_tokens: 2000}}}));
  await page.reload();
  await expect(page.getByRole('textbox', {name: 'Message', exact: true})).toBeEditable();
  await expect(meter).not.toBeVisible();
  await menu(page, 'Add', 'Show the context');
  await expect(page.getByText('Estimated 2,000 tokens, window unknown', {exact: true})).toBeVisible();
});

test('dark mode follows the account menu', async ({page}, info) => {
  const state = await fixture(page);
  state.chat.messages = [{id: 'u1', role: 'user', content: 'Show me dark mode'}, {id: 'a1', role: 'assistant', content: 'Here it is, with a `code` sample and a [link](https://example.com).', parts: []}];
  await page.goto('index.html#/chat/conversation-1');
  await page.getByRole('button', {name: 'Account of test-user', exact: true}).click();
  await page.getByRole('radio', {name: 'Dark', exact: true}).click();
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'dark');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(800);
  await shot(page, 'dark', info.project.name);
  expect(await noOverflow(page)).toBe(true);
});

// The five families of the menu, each in the two modes: chosen, kept for the console too, and no page is wider than its window.
for (const [name, key, fiori] of [['Evergreen', 'evergreen'], ['Cinque', 'cinque'], ['Horizon', 'horizon', 'horizon'], ['Quartz', 'quartz', 'quartz'], ['High contrast', 'contrast', 'contrast']]) test(`the theme ${name} is chosen, kept, and leaves the pages whole`, async ({page}, info) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  const state = await fixture(page), root = page.locator('html');
  state.chat.messages = [{id: 'u1', role: 'user', content: 'What can you do?'}, {id: 'a1', role: 'assistant', content: 'I read **orders** and `CDS views`.\n\n- [Orders](https://example.com)\n- Suppliers', parts: []}];
  await page.goto('index.html#/chat/conversation-1');
  await page.getByRole('button', {name: 'Account of test-user', exact: true}).click();
  await page.getByRole('radio', {name, exact: true}).click(); await page.keyboard.press('Escape');
  const on = async () => { await expect(root).toHaveAttribute('data-look', fiori ? 'fiori' : key); if (fiori) await expect(root).toHaveAttribute('data-fiori', fiori); };
  await on(); expect(await page.evaluate(() => localStorage.getItem('agent-look'))).toBe(key);
  await page.reload(); await on(); await expect(page.getByText('I read', {exact: false})).toBeVisible();
  // An icon of the page is SAP's with a theme of SAP, and Tabler's otherwise.
  const icon = page.locator('#container-workspace---app--navAgentsIcon, [id$="navAgentsIcon"]').first();
  await expect(icon.locator('.glyph')).toHaveCount(fiori ? 1 : 0);
  await page.waitForTimeout(500); await shot(page, `look-${key}`, info.project.name); expect(await noOverflow(page)).toBe(true);
  await page.evaluate(() => localStorage.setItem('workspace-mode', 'dark')); await page.reload(); await expect(root).toHaveAttribute('data-mode', 'dark'); await expect(page.getByText('I read', {exact: false})).toBeVisible();
  await page.waitForTimeout(500); await shot(page, `look-${key}-dark`, info.project.name);
  await page.getByRole('button', {name: 'Agents', exact: true}).click(); await page.waitForTimeout(400); await shot(page, `look-${key}-agents`, info.project.name); expect(await noOverflow(page)).toBe(true);
  expect(errors).toEqual([]);
});

test('copy button reports clipboard success and failure', async ({page}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {
      writeText: async (text: string) => {
        if ((window as any).denyCopy) throw new Error('denied');
        (window as any).copiedText = text;
      }
    }});
  });
  const state = await fixture(page);
  state.chat.messages = [{id: 'a1', role: 'assistant', content: '**Copy this response**', parts: []}];
  await page.goto('index.html#/chat/conversation-1');
  const copy = page.locator('cq-copy-button').getByRole('button', {name: 'Copy response', exact: true});
  await copy.click();
  await expect.poll(() => page.evaluate(() => (window as any).copiedText)).toBe('**Copy this response**');
  await expect(page.getByText('Response copied.', {exact: true})).toBeVisible();
  await page.evaluate(() => { (window as any).denyCopy = true; });
  await copy.click();
  await expect(page.getByText('Could not copy the response. Check clipboard access in your browser.', {exact: true})).toBeVisible();
});

test('the side panel is resized with the handle and keeps its share', async ({page}, info) => {
  test.skip(page.viewportSize()!.width <= 832, 'In a narrow window the side lies over the pane');
  const state = await fixture(page);
  state.chat.messages = [{id: 'u1', role: 'user', content: 'Hello'}, {id: 'a1', role: 'assistant', content: 'An answer.', parts: []}];
  await page.goto('index.html#/chat/conversation-1');
  await page.getByRole('button', {name: 'Steps of this answer', exact: true}).click();
  const side = page.locator('cq-resizable-panel.wsSidePanel');
  await expect(side).toBeVisible();
  const before = (await side.boundingBox())!.width;
  const handle = page.getByRole('separator');
  await handle.focus();
  await page.keyboard.press('ArrowLeft');
  await expect.poll(async () => (await side.boundingBox())!.width).toBeGreaterThan(before + 20);
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down(); await page.mouse.move(box.x - 120, box.y + box.height / 2, {steps: 4}); await page.mouse.up();
  const wide = (await side.boundingBox())!.width;
  expect(wide).toBeGreaterThan(before + 100);
  await shot(page, 'resized', info.project.name);
  await page.getByRole('button', {name: 'Close the details', exact: true}).click();
  await page.getByRole('button', {name: 'Steps of this answer', exact: true}).click();
  await expect.poll(async () => Math.abs((await side.boundingBox())!.width - wide)).toBeLessThan(4);
  expect(await noOverflow(page)).toBe(true);
});
