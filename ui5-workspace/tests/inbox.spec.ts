import {test, expect, type Page} from '@playwright/test';

const SHOTS = process.env.SHOTS || '';
async function shot(page: Page, name: string, project: string) { if (SHOTS) await page.screenshot({path: `${SHOTS}/${name}-${project}.png`, scale: 'css'}); }
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const small = (page: Page) => page.viewportSize()!.width <= 832;
const ago = (minutes: number) => new Date(Date.now() - minutes * 60000).toISOString();

const row = (over: any) => ({id: 'a1', kind: 'approval', title: 'Approve the supplier review', workflow_name: 'RFP review', item_title: 'Doc4711 Office chairs', status: 'waiting', created_at: ago(125), expires_at: ago(-2880), decided_by: null, decided_by_name: null, decided_at: null, resume_status: null, text: '## From reviewer\nBid A is complete.\n<img src=x onerror="window.hacked=1"> **not bold**', question: null, note: null, answer: null, ...over});

/** Answers as agents/inbox_routes.py does: the same keys, the same texts. */
async function fixture(page: Page, {approver = true, items = [row({}), row({id: 'b2', kind: 'input', title: 'Which cost centre?', item_title: null, question: 'Which cost centre takes the invoice?', text: 'Which cost centre takes the invoice?\n\n## From reader\nInvoice 90001, EUR 1,200', created_at: ago(20)}), row({id: 'c3', title: 'Release the report', status: 'approved', decided_by: 'ann@example.com', decided_by_name: 'Ann Example', decided_at: ago(60), note: 'Looks fine.'})]} = {}) {
  const requests: {path: string; method: string; body: any}[] = [];
  const state: {refuse?: {status: number; detail: string}; hold?: Promise<void>} = {};
  await page.route('**/admin/api/**', route => route.fulfill({status: 403, json: {detail: 'Admin scope required'}}));
  await page.route('**/chat/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/me')) return route.fulfill({json: {principal: 'test-user', developer: false, approver, models: [], limits: {max_files: 5, max_file_bytes: 1000000, media_types: []}}});
    if (path.endsWith('/catalog')) return route.fulfill({json: {agents: [], skills: [], tool_sources: []}});
    return route.fulfill({json: []});
  });
  await page.route('**/inbox/api/**', async route => {
    const req = route.request(), url = new URL(req.url()), parts = url.pathname.split('/'), method = req.method();
    requests.push({path: url.pathname + url.search, method, body: req.postDataJSON()});
    const list = ({text, question, note, answer, ...rest}: any) => rest;
    if (url.pathname.endsWith('/count')) return route.fulfill({json: {waiting: items.filter(i => i.status === 'waiting').length}});
    if (url.pathname.endsWith('/items')) return route.fulfill({json: items.filter(i => (i.status === 'waiting') === (url.searchParams.get('status') !== 'decided')).map(list)});
    const item = items.find(i => i.id === parts[4]);
    if (!item) return route.fulfill({status: 404, json: {detail: 'Approval not found'}});
    if (method === 'POST') {
      await state.hold;
      if (state.refuse) return route.fulfill({status: state.refuse.status, json: {detail: state.refuse.detail}});
      const {decision, note, answer} = req.postDataJSON();
      Object.assign(item, {status: decision === 'reject' ? 'rejected' : 'approved', note: note || null, answer: answer || null, decided_by: 'test-user', decided_at: new Date().toISOString()});
    }
    return route.fulfill({json: item});
  });
  return {requests, items, state};
}
const posts = (s: {requests: any[]}) => s.requests.filter(r => r.method === 'POST');
const button = (page: Page, name: string | RegExp) => page.getByRole('button', {name, exact: typeof name === 'string'});

test('an approver sees the count and approves with a note', async ({page}, info) => {
  const s = await fixture(page);
  await page.goto('index.html');
  await button(page, 'Inbox, 2 waiting').click();
  await expect(page.locator('cq-item.wsInboxRow')).toHaveCount(2);
  await expect(page.locator('cq-item.wsInboxRow').first()).toContainText('2 hr. ago');
  await shot(page, 'inbox-list', info.project.name);
  await button(page, /^Approve the supplier review/).click();
  await expect(page.locator('.wsPlain').filter({hasText: 'Bid A is complete.'})).toBeVisible();
  if (!small(page)) await expect(page.locator('cq-item.wsInboxRow[selected]')).toHaveCount(1);
  await shot(page, 'inbox-approval', info.project.name);
  // The text is data: no markup of it is ever made into elements.
  await expect(page.getByText('**not bold**')).toBeVisible();
  expect(await page.evaluate(() => (window as any).hacked)).toBeUndefined();
  await page.getByRole('textbox', {name: 'Note', exact: true}).fill('Checked the bids.');
  await button(page, 'Approve').click();
  await expect.poll(() => posts(s).length).toBe(1);
  expect(posts(s)[0]).toEqual({path: '/inbox/api/items/a1/decision', method: 'POST', body: {decision: 'approve', note: 'Checked the bids.'}});
  await expect(page.getByText('Approved. The workflow continues.')).toBeVisible();
  // On a wide page the next item opens; on a narrow one the list is back.
  await expect(page).toHaveURL(small(page) ? /#\/inbox$/ : /#\/inbox\/b2$/);
  await expect(button(page, 'Inbox, 1 waiting')).toBeVisible();
  await expect(page.locator('cq-item.wsInboxRow')).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe('CQ-ITEM');
  expect(await noOverflow(page)).toBe(true);
  // The message about the first decision does not lie on the buttons of the next item.
  if (!small(page)) { await button(page, 'Decline').click({timeout: 2000}); await expect.poll(() => posts(s)[1]?.body).toEqual({decision: 'reject'}); }
});

test('a question needs an answer; the last item leaves an empty inbox', async ({page}, info) => {
  const s = await fixture(page, {items: [row({id: 'b2', kind: 'input', title: 'Which cost centre?', question: 'Which one?', text: 'Which one?\n\n## From reader\nInvoice 90001'})]});
  await page.goto('index.html#/inbox/b2');
  await expect(page.getByText('Which one?', {exact: true})).toHaveCount(1);
  await button(page, 'Send answer').click();
  await expect(page.getByText('Enter an answer.')).toBeVisible();
  expect(posts(s)).toEqual([]);
  await page.getByRole('textbox', {name: 'Your answer'}).fill('  4711\n');
  await expect(page.getByText('Enter an answer.')).not.toBeVisible();
  await shot(page, 'inbox-question', info.project.name);
  await button(page, 'Send answer').click();
  await expect.poll(() => posts(s)[0]?.body).toEqual({decision: 'answer', answer: '4711'});
  await expect(page.getByText('Nothing is waiting for you')).toBeVisible();
  await expect(button(page, 'Inbox')).toBeVisible();
  await shot(page, 'inbox-empty', info.project.name);
});

test('a decided item is read only and names who decided', async ({page}, info) => {
  await fixture(page);
  await page.goto('index.html#/inbox/c3');
  await expect(page.getByText('Ann Example (ann@example.com)')).toBeVisible();
  await expect(page.getByText('Looks fine.')).toBeVisible();
  await expect(button(page, 'Approve')).not.toBeVisible();
  await expect(page.getByRole('textbox', {name: 'Note', exact: true})).not.toBeVisible();
  await shot(page, 'inbox-decided', info.project.name);
  if (small(page)) await button(page, 'Back to the inbox').click();
  await expect(page.getByRole('tab', {name: /Decided/})).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tab', {name: /Waiting/}).click();
  await expect(page.locator('cq-item.wsInboxRow')).toHaveCount(2);
});

test('refusals: a field, a decision made elsewhere, a failed server; the draft stays', async ({page}, info) => {
  const s = await fixture(page);
  await page.goto('index.html#/inbox/a1');
  const note = page.getByRole('textbox', {name: 'Note', exact: true});
  await note.fill('My note');
  s.state.refuse = {status: 422, detail: 'note: must be at most 2,000 characters'};
  await button(page, 'Reject').click();
  await expect(page.getByText('must be at most 2,000 characters', {exact: true})).toBeVisible();
  s.state.refuse = {status: 500, detail: 'Internal error'};
  await button(page, 'Reject').click();
  await expect(page.getByText('Internal error')).toBeVisible();
  await expect(note).toHaveValue('My note');
  await shot(page, 'inbox-error', info.project.name);
  // Leaving and coming back keeps what was typed.
  await button(page, 'Conversations').click();
  await button(page, /^Inbox/).click();
  await button(page, /^Approve the supplier review/).click();
  await expect(note).toHaveValue('My note');
  s.state.refuse = {status: 409, detail: 'This approval was already decided.'};
  Object.assign(s.items[0], {status: 'rejected', decided_by: 'bob', decided_at: ago(1)});
  await button(page, 'Approve').click();
  await expect(page.getByText('This approval was already decided.')).toBeVisible();
  await expect(button(page, 'Approve')).not.toBeVisible();
  await expect(page.getByText('Rejected', {exact: true}).first()).toBeVisible();
});

test('nothing can be sent twice while a decision is on its way', async ({page}) => {
  const s = await fixture(page);
  let release = () => {}; s.state.hold = new Promise(r => { release = r; });
  await page.goto('index.html#/inbox/a1');
  await button(page, 'Approve').click();
  await expect(button(page, 'Approving…')).toBeDisabled();
  await expect(button(page, 'Reject')).toBeDisabled();
  release();
  await expect(page.getByText('Approved. The workflow continues.')).toBeVisible();
  expect(posts(s).length).toBe(1);
});

test('without the role there is no inbox and no request to it', async ({page}) => {
  const s = await fixture(page, {approver: false});
  await page.goto('index.html#/inbox/a1');
  await expect(page.getByText('The inbox is for approvers')).toBeVisible();
  await expect(button(page, /^Inbox/)).not.toBeVisible();
  expect(s.requests).toEqual([]);
});

test('an unknown item, an expired session and an unsaved agent', async ({page}) => {
  await fixture(page);
  await page.goto('index.html#/inbox/zzz');
  await expect(page.getByText('This item is not there')).toBeVisible();
  await page.goto('index.html#/agents/mine/new');
  await page.getByRole('textbox', {name: 'Name', exact: true}).fill('Unsaved');
  await button(page, /^Inbox/).click();
  await expect(page.getByRole('heading', {name: 'Discard changes?', exact: true})).toBeVisible();
  await button(page, 'Discard').click();
  await expect(page).toHaveURL(/#\/inbox$/);
  await page.route('**/inbox/api/**', route => route.fulfill({status: 401, json: {detail: 'Not signed in'}}));
  await button(page, 'Refresh the inbox').click();
  await expect(button(page, 'Sign in again')).toBeVisible();
});

test('a long text scrolls and the buttons stay in a short phone viewport', async ({page, isMobile}, info) => {
  test.skip(!isMobile, 'Phone and tablet');
  await fixture(page, {items: [row({text: 'A long line of the review. '.repeat(400) + 'x'.repeat(400)})]});
  await page.setViewportSize({width: 360, height: 500});
  await page.goto('index.html#/inbox/a1');
  const box = await button(page, 'Approve').boundingBox();
  expect(box!.y + box!.height).toBeLessThan(500);
  expect(await noOverflow(page)).toBe(true);
  await shot(page, 'inbox-short', info.project.name);
});
