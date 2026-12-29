import {test, expect, type Page} from '@playwright/test';

// The backend is a fake: the shapes and texts follow agents/webchat/memory_routes.py and memory_store.py.
const SHOTS = process.env.SHOTS || '';
const shot = async (page: Page, name: string, project: string) => { if (SHOTS) await page.screenshot({path: `${SHOTS}/${name}-${project}.png`, scale: 'css'}); };
const note = (id: string, scope: string, title: string, content: string, by = 'agent') => ({id, scope, title, content, updated_by: by, updated_at: new Date(Date.now() - 7200000).toISOString()});
const NOTES = () => [note('n1', 'shared', 'Answers in German', 'Prefers short answers in German.\n<b>not bold</b>'), note('n2', 'shared', 'Works on S/4HANA', 'System A4H, client 001.', 'user'),
  note('n3', 'admin:Helper', 'Naming', 'Uses the prefix Z.'), note('n4', 'mine:gone', 'Old', 'Of an agent that is gone.')];

async function fixture(page: Page, {on = true, notes = NOTES(), limit = 50, approver = false, messages = [] as any[]} = {}) {
  const state = {notes, enabled: true, calls: [] as string[], refuse: null as null | {status: number; detail: string}};
  const scopes: any = {shared: ['shared', 'About me', true], 'admin:Helper': ['admin', 'Helper', true], 'mine:gone': ['mine', null, false]};
  const chat = {id: 'conversation-1', title: 'Test', agent_ref: null, model: null, status: 'idle', access: 'basic', usage: {}, messages};
  await page.route('**/admin/api/**', route => route.fulfill({status: 403, json: {detail: 'Admin scope required'}}));
  await page.route('**/inbox/api/**', route => route.fulfill({json: {waiting: 2}}));
  await page.route('**/chat/api/**', async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname, method = req.method(), id = path.split('/').at(-1);
    if (path.endsWith('/me')) return route.fulfill({json: {principal: 'test-user', developer: false, memory: on, connectors: true, approver, models: [], limits: {max_files: 5, max_file_bytes: 1000000}}});
    if (path.includes('/my/memory')) {
      if (method !== 'GET') {
        state.calls.push(`${method} ${path.replace('/chat/api/my/memory', '')}${url.search} ${req.postData() || ''}`.trim());
        if (state.refuse) return route.fulfill({status: state.refuse.status, json: {detail: state.refuse.detail}});
      }
      if (path.endsWith('/settings')) { state.enabled = req.postDataJSON().enabled; return route.fulfill({json: {enabled: state.enabled}}); }
      if (path.endsWith('/memory') && method === 'DELETE') { const s = url.searchParams.get('scope'); state.notes = s ? state.notes.filter(n => n.scope !== s) : []; return route.fulfill({status: 204}); }
      if (path.endsWith('/memory')) return route.fulfill({json: {enabled: state.enabled, limits: {notes: limit, content: 4000, title: 80},
        scopes: Object.entries(scopes).filter(([s]) => s === 'shared' || state.notes.some(n => n.scope === s)).map(([scope, [kind, name, exists]]: any) => ({scope, kind, name, exists, active: exists,
          notes: state.notes.filter(n => n.scope === scope).map(({content, scope: _, ...n}) => ({...n, summary: content.split('\n')[0]}))}))}});
      if (method === 'POST') { const n = {...note('new', '', '', '', 'user'), ...req.postDataJSON()}; state.notes = [n, ...state.notes]; return route.fulfill({status: 201, json: n}); }
      const n = state.notes.find(x => x.id === id);
      if (!n) return route.fulfill({status: 404, json: {detail: 'No such note'}});
      if (method === 'DELETE') { state.notes = state.notes.filter(x => x !== n); return route.fulfill({status: 204}); }
      if (method === 'PUT') Object.assign(n, req.postDataJSON(), {updated_by: 'user'});
      return route.fulfill({json: n});
    }
    if (path.endsWith('/my/connectors')) return route.fulfill({json: {limits: {enabled: 10}, connectors: []}});
    if (path.endsWith('/catalog')) return route.fulfill({json: {agents: [], skills: []}});
    if (path.includes('/my/')) return route.fulfill({json: []});
    if (path.endsWith('/context')) return route.fulfill({status: 404, json: {detail: 'x'}});
    if (path.endsWith('/conversations')) return route.fulfill({json: [chat]});
    return route.fulfill({json: chat});
  });
  return state;
}
const button = (page: Page, name: string | RegExp) => page.getByRole('button', {name, exact: typeof name === 'string'});
const title = (page: Page) => page.getByRole('textbox', {name: 'Title', exact: true});
const content = (page: Page) => page.getByRole('textbox', {name: 'Note', exact: true});
const memory = (page: Page) => page.locator('cq-card.wsMemory');

test('notes are read, changed and deleted; text stays text', async ({page}, info) => {
  const state = await fixture(page, {approver: true});
  await page.goto('index.html');
  await button(page, 'Memory').click();
  await expect(memory(page)).toHaveCount(3);
  await expect(memory(page).nth(0)).toContainText('Answers in German');
  await expect(page.getByText('2 of 50')).toBeVisible();
  await expect(memory(page).nth(2)).toContainText('Of an agent that is gone.');
  await expect(button(page, /^Add a note to/)).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await shot(page, 'memory', info.project.name);
  await button(page, /^Answers in German/).click();
  await expect(page).toHaveURL(/#\/memory\/n1$/);
  await expect(content(page)).toHaveValue('Prefers short answers in German.\n<b>not bold</b>');
  if (SHOTS) await page.waitForTimeout(600);
  await shot(page, 'memory-note', info.project.name);
  await content(page).fill('Prefers English now.');
  await button(page, 'Save note').click();
  await expect(content(page)).toBeHidden();
  await expect(page).toHaveURL(/#\/memory$/);
  await expect(memory(page).nth(0)).toContainText('Prefers English now.');
  await button(page, /^Answers in German/).click();
  await button(page, 'Delete').first().click();
  await expect(page.getByText('“Answers in German” is deleted. Agents no longer get it.')).toBeVisible();
  await page.getByRole('alertdialog').locator('visible=true').first().waitFor();
  await page.locator('cq-alert-dialog').filter({hasText: 'Delete this note?'}).getByRole('button', {name: 'Delete', exact: true}).click();
  await expect(memory(page).nth(0)).not.toContainText('Answers in German');
  expect(state.calls).toEqual(['PUT /notes/n1 {"title":"Answers in German","content":"Prefers English now."}', 'DELETE /notes/n1']);
});

test('a new note is checked, a refusal keeps what was written, and closing asks first', async ({page}) => {
  const state = await fixture(page);
  await page.goto('index.html#/memory');
  await button(page, 'Add a note to About me').click();
  await expect(title(page)).toBeFocused();
  await button(page, 'Save note').click();
  await expect(page.getByText('Enter a title.')).toBeVisible();
  await title(page).fill('x'.repeat(81)); await content(page).fill('Likes tea.');
  await button(page, 'Save note').click();
  await expect(page.getByText('Use at most 80 characters.')).toBeVisible();
  expect(state.calls).toEqual([]);
  await title(page).fill('Tea');
  await page.keyboard.press('Escape');
  await expect(page.getByText('What you wrote is not saved.').locator('visible=true')).toBeVisible();
  await page.locator('cq-alert-dialog').filter({hasText: 'Discard changes?'}).getByRole('button', {name: 'Cancel', exact: true}).click();
  await expect(title(page)).toHaveValue('Tea');
  state.refuse = {status: 409, detail: 'This memory is full (50 notes)'};
  await button(page, 'Save note').click();
  await expect(page.locator('cq-alert').filter({hasText: 'This memory is full (50 notes)', visible: true})).toBeVisible();
  await expect(content(page)).toHaveValue('Likes tea.');
  state.refuse = null;
  await button(page, 'Save note').click();
  await expect(memory(page).nth(0)).toContainText('Likes tea.');
  expect(state.calls.at(-1)).toBe('POST /notes {"scope":"shared","title":"Tea","content":"Likes tea."}');
});

test('switching off, one memory, everything', async ({page}, info) => {
  const state = await fixture(page);
  await page.goto('index.html#/memory');
  const toggle = page.getByRole('switch', {name: 'Remember things between conversations'});
  await toggle.click();
  await expect(page.getByText('Agents neither read nor save notes.')).toBeVisible();
  state.refuse = {status: 500, detail: ''};
  await toggle.click();
  await expect(page.getByText('The setting could not be changed. Try again.')).toBeVisible();
  await expect(toggle).not.toBeChecked();
  state.refuse = null;
  await button(page, 'Delete the notes of Helper').click();
  await expect(page.getByText('Every note of “Helper” is deleted. This cannot be undone.')).toBeVisible();
  await shot(page, 'memory-ask', info.project.name);
  await page.locator('cq-alert-dialog').filter({hasText: 'Delete these notes?'}).getByRole('button', {name: 'Delete', exact: true}).click();
  await expect(memory(page)).toHaveCount(2);
  await button(page, 'Forget everything').click();
  await page.locator('cq-alert-dialog').filter({hasText: 'Forget everything?'}).getByRole('button', {name: 'Forget everything', exact: true}).click();
  await expect(page.getByText('No notes yet.').first()).toBeVisible();
  await expect(button(page, 'Forget everything')).toHaveCount(0);
  expect(state.calls.slice(2)).toEqual(['DELETE ?scope=admin%3AHelper', 'DELETE']);
});

test('a full memory takes no note', async ({page}) => {
  await fixture(page, {limit: 2});
  await page.goto('index.html#/memory');
  await expect(page.getByText('This memory is full. Delete a note to add another.')).toBeVisible();
  await expect(button(page, 'Add a note to About me')).toHaveCount(0);
});

test('an answer says what was remembered, and leads to the note', async ({page}, info) => {
  await fixture(page, {messages: [{id: 'u1', role: 'user', content: 'Answer in German', parts: [], files: []}, {id: 'a1', role: 'assistant', status: 'done', content: 'Gern.', files: [], parts: [
    {type: 'memory', action: 'saved', note_id: 'n1', title: 'Answers in German', scope: 'shared'}, {type: 'memory', action: 'saved', note_id: 'n9', title: 'Gone since', scope: 'orchestrator'}, {type: 'memory', action: 'deleted', note_id: 'n8', title: 'Old fact', scope: 'orchestrator'}]}]});
  await page.goto('index.html#/chat/conversation-1');
  await expect(page.getByText('Remembered for all your agents:')).toBeVisible();
  await expect(page.getByText('Removed from memory:')).toBeVisible();
  await expect(page.getByRole('link', {name: 'Old fact'})).toHaveCount(0);
  await shot(page, 'memory-line', info.project.name);
  await page.getByRole('link', {name: 'Answers in German'}).click();
  await expect(content(page)).toHaveValue(/Prefers short answers/);
  await button(page, 'Cancel').click();
  await expect(page).toHaveURL(/#\/memory$/);
  await page.goto('index.html#/memory/n9');
  await expect(page.getByText('This note no longer exists.')).toBeVisible();
});

test('no place for memory where it is switched off', async ({page}) => {
  await fixture(page, {on: false});
  await page.goto('index.html#/memory');
  await expect(page.getByText('Memory is switched off')).toBeVisible();
  await expect(button(page, 'Memory')).toHaveCount(0);
});
