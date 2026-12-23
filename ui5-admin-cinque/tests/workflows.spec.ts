import {test, expect, type Page} from '@playwright/test';
import {box, button, choose, dialog, fake, heading, noOverflow, question, shot} from './fake';

const PATH = '/workflows/5';
const steps = (page: Page) => page.locator('cq-flow-node');
const step = (page: Page, text: string | RegExp) => steps(page).filter({hasText: text}).first();
const lane = (page: Page, text: string) => page.locator('cq-flow-group[variant=lane]').filter({hasText: text});
const panel = (page: Page) => page.locator('cq-drawer[id$="--panel"]');
const small = (page: Page) => page.viewportSize()!.width < 1200;
/** The settings lie over the picture on a small window. */
const shut = async (page: Page) => { if (small(page) && await panel(page).evaluate((d: any) => d.open)) { await panel(page).getByRole('button', {name: 'Close'}).click(); await expect(panel(page)).toHaveJSProperty('open', false); } };
const plus = (page: Page, name: string | RegExp) => page.locator('cq-flow').getByRole('button', {name});
const add = async (page: Page, at: string | RegExp, what: string | RegExp) => { await shut(page); await plus(page, at).click(); await page.getByRole('option', {name: what}).click(); await expect(page.locator('cq-command')).toBeHidden(); };
const menu = async (page: Page, of: string, item: string) => { await shut(page); await button(page, `Actions for ${of}`).first().click(); await page.getByRole('menuitem', {name: item}).click(); };
const order = (x: any[]) => [...x].sort((a, b) => `${a.branch_key} ${a.position}`.localeCompare(`${b.branch_key} ${b.position}`));
const save = async (page: Page, s: any) => { await shut(page); await button(page, 'Save').click(); await expect.poll(() => s.sent('PUT', PATH).length).toBe(1); return s.sent('PUT', PATH)[0].body; };
const open = async (page: Page) => { const s = await fake(page); await page.goto('index.html#/workflows/5'); await expect(steps(page)).toHaveCount(5); return s; };

test('the picture shows the order the steps run in', async ({page}, info) => {
  await fake(page); await page.goto('index.html#/workflows');
  await expect(page.getByText('Waiting for a person')).toHaveCount(1);
  await noOverflow(page); await shot(page, 'workflows', info.project.name);
  await page.getByRole('link', {name: 'RFP review'}).click();
  await expect(steps(page)).toHaveCount(5);
  await expect(step(page, 'lists up to 3')).toContainText('List the bids.');
  await expect(lane(page, 'legal')).toContainText('Needs a legal check.');
  await expect(step(page, 'Approval')).toContainText('Waits up to a day');
  // Nothing is changed by looking.
  await expect(button(page, 'Save')).toHaveCount(0);
  await noOverflow(page); await shot(page, 'workflow', info.project.name);
});

test('a change sends everything else exactly as it is stored', async ({page}) => {
  const s = await open(page), {id, ...stored} = structuredClone(s.d.workflows[0]);
  await step(page, 'Prepare the list.').click(); await box(page, 'What to do').fill('Prepare it.');
  await expect(step(page, 'Prepare it.')).toBeVisible();
  const body = await save(page, s), want = structuredClone(stored); want.steps[0].instructions = 'Prepare it.';
  expect({...body, steps: order(body.steps)}).toEqual({...want, steps: order(want.steps)});
  await expect(button(page, 'Save')).toHaveCount(0);
});

test('steps are added where the plus is, moved and removed', async ({page}, info) => {
  const s = await open(page);
  await plus(page, /between invoice-agent and invoice-agent/).click(); await shot(page, 'workflow-picker', info.project.name);
  // One step lists the items already.
  await expect(page.getByRole('option', {name: /^For each item/})).toHaveCount(0);
  await page.getByRole('option', {name: /^Condition/}).click();
  await button(page, 'Add rule').click(); await box(page, 'Value').fill('urgent'); await choose(page, 'Then', 'Stop here');
  await shot(page, 'workflow-condition', info.project.name);
  await menu(page, 'Condition', 'Move up');
  await add(page, /after reviewer/, /^Question/);
  await box(page, 'Title').fill('Cost centre'); await box(page, 'Question').fill('Which one?');
  await expect(step(page, 'Cost centre')).toBeVisible();
  const sent = (await save(page, s)).steps;
  expect(sent.filter((x: any) => !x.branch_key).map((x: any) => [x.kind, x.position])).toEqual([['condition', 1], ['agent', 2], ['agent', 3], ['approval', 4]]);
  expect(sent.find((x: any) => x.kind === 'condition').config.rules).toEqual([{when: {source: 'text', field: '', op: 'contains', value: 'urgent', case_sensitive: false}, then: {action: 'stop', output: ''}}]);
  expect(sent.find((x: any) => x.kind === 'input')).toMatchObject({branch_key: 'legal', position: 2, config: {title: 'Cost centre', question: 'Which one?', expires_after_hours: 168}});
});

test('what is typed is one step back, and what is deleted comes back', async ({page}) => {
  await open(page);
  await step(page, 'Check the terms.').click(); await box(page, 'What to do').fill('Read it twice.'); await expect(step(page, 'Read it twice.')).toBeVisible();
  await menu(page, 'Approve the review', 'Delete'); await expect(steps(page)).toHaveCount(4);
  await button(page, 'Undo').click(); await expect(steps(page)).toHaveCount(5); await expect(step(page, 'Read it twice.')).toBeVisible();
  await button(page, 'Undo').click(); await expect(step(page, 'Check the terms.')).toBeVisible(); await expect(button(page, 'Save')).toHaveCount(0);
  await button(page, 'Redo').click(); await expect(step(page, 'Read it twice.')).toBeVisible();
});

test('typing keeps the field and the place in it', async ({page}) => {
  await open(page);
  await step(page, 'Check the terms.').click(); const field = box(page, 'What to do'); await field.click(); await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('One two three', {delay: 15}); await page.waitForTimeout(900); await page.keyboard.type(' four');
  await expect(field).toBeFocused(); await expect(field).toHaveValue('One two three four'); await expect(step(page, 'One two three four')).toBeVisible();
});

test('a wrong step is named by its place and shown', async ({page}, info) => {
  const s = await open(page);
  await step(page, 'Approve the review').click(); await box(page, 'Title').fill('');
  await shut(page); await expect(page.getByText('One thing is not complete').first()).toBeVisible();
  await button(page, 'Save').click();
  await expect(page.getByText(/For each item, after the branches, step 1 \(Approval\): /)).toBeAttached();
  await expect(panel(page)).toHaveJSProperty('open', true); await expect(box(page, 'Title')).toBeVisible(); await expect(panel(page).getByText('An approval step needs a title.')).toBeVisible(); await shot(page, 'workflow-wrong', info.project.name);
  await box(page, 'Title').fill('Approve it'); await expect(panel(page).getByText('An approval step needs a title.')).toHaveCount(0);
  expect(s.sent('PUT', PATH)).toHaveLength(0);
});

test('a renamed branch keeps its step, a second one needs a key of its own', async ({page}, info) => {
  const s = await open(page);
  await lane(page, 'legal').getByText('legal', {exact: true}).click(); await box(page, 'Key').fill('contract');
  await expect(lane(page, 'contract')).toBeVisible();
  await shut(page); await button(page, 'Add branch').click(); await expect(lane(page, 'branch-2')).toBeVisible();
  await expect(box(page, 'Key')).toBeFocused(); await box(page, 'Key').fill('contract'); await expect(page.getByText('Another branch has this key.').first()).toBeAttached();
  await box(page, 'Key').fill('price'); await add(page, 'Add a step to price', 'invoice-agent'); await shut(page); await shot(page, 'workflow-branches', info.project.name);
  const body = await save(page, s);
  expect(body.branches.map((b: any) => b.key)).toEqual(['contract', 'price']);
  expect(body.steps.filter((x: any) => x.branch_key).map((x: any) => [x.branch_key, x.agent_name])).toEqual([['contract', 'reviewer'], ['price', 'invoice-agent']]);
});

test('the branches go with the step that lists the items, after a question', async ({page}) => {
  await open(page);
  await step(page, 'List the bids.').click(); await page.getByRole('switch', {name: 'Lists the items'}).click();
  await question(page).getByRole('button', {name: 'Cancel'}).click(); await expect(page.getByRole('switch', {name: 'Lists the items'})).toBeChecked(); await expect(lane(page, 'legal')).toBeVisible();
  await page.getByRole('switch', {name: 'Lists the items'}).click(); await question(page).getByRole('button', {name: 'Remove'}).click();
  await expect(lane(page, 'legal')).toHaveCount(0); await expect(steps(page)).toHaveCount(4);
});

test('the keyboard moves, deletes and copies a step', async ({page}, info) => {
  test.skip(info.project.name !== 'desktop', 'Keys are for a window with a keyboard.');
  const s = await open(page); await step(page, 'Prepare the list.').click();
  await page.keyboard.press('ControlOrMeta+c'); await page.keyboard.press('ControlOrMeta+v'); await expect(steps(page)).toHaveCount(6);
  await page.keyboard.press('ControlOrMeta+z'); await expect(steps(page)).toHaveCount(5);
  await step(page, 'Prepare the list.').click(); await page.keyboard.press('Delete'); await expect(steps(page)).toHaveCount(4);
  expect((await save(page, s)).steps).toHaveLength(3);
});

test('a step is dragged to another place', async ({page}, info) => {
  test.skip(info.project.name !== 'desktop', 'A mouse.');
  const s = await open(page), from = (await step(page, 'Prepare the list.').boundingBox())!, to = (await plus(page, 'Add a step after reviewer').boundingBox())!;
  await page.mouse.move(from.x + 90, from.y + 20); await page.mouse.down(); await page.mouse.move(from.x + 90, from.y + 60, {steps: 4}); await page.mouse.move(to.x + 9, to.y + 9, {steps: 12}); await page.mouse.up();
  expect((await save(page, s)).steps.filter((x: any) => x.branch_key).map((x: any) => x.instructions)).toEqual(['Check the terms.', 'Prepare the list.']);
});

test('settings of the workflow and of its items', async ({page}) => {
  const s = await open(page);
  await step(page, 'Start').click(); await box(page, 'API slug').fill('rfp-2'); await shut(page);
  await page.locator('cq-flow-group[variant=frame]').getByText('For each item').click(); await page.getByRole('spinbutton', {name: 'Items at the same time'}).fill('4');
  await expect(page.locator('cq-flow-group[variant=frame]')).toContainText('4 at a time');
  expect(await save(page, s)).toMatchObject({api_slug: 'rfp-2', max_parallel_items: 4, name: 'RFP review'});
});

test('a new workflow is created, run and seen', async ({page}, info) => {
  const s = await fake(page); await page.goto('index.html#/workflows/new');
  await box(page, 'Name').fill('Daily check'); await add(page, 'Add a step to The first step', /^For each item/);
  await expect(page.getByText('Every item')).toBeAttached(); await choose(page, 'Agent', 'invoice-agent'); await box(page, 'What to do').fill('Check it.');
  await shut(page); await shot(page, 'workflow-new', info.project.name); await button(page, 'Create').click();
  await expect.poll(() => s.sent('POST', '/workflows')[0]?.body).toMatchObject({name: 'Daily check', enabled: true, branches: [], steps: [{agent_name: 'invoice-agent', position: 1, fan_out: true}]});
  await expect(heading(page, 'Daily check')).toBeVisible();
  if (page.viewportSize()!.width > 832) await button(page, 'Run now').click(); else { await button(page, 'Actions for Daily check').click(); await page.getByRole('menuitem', {name: 'Run now'}).click(); }
  await expect(page).toHaveURL(/#\/workflow-runs\/w1$/); await noOverflow(page); await shot(page, 'workflow-run', info.project.name);
});

test('a decision is taken on the run', async ({page}, info) => {
  const s = await fake(page); await page.goto('index.html#/workflow-runs/w1');
  await button(page, 'Decide: Approve the review').click();
  await expect(page.getByText('<b>not bold</b>')).toBeVisible(); await shot(page, 'decision', info.project.name);
  await box(page, 'Note').fill('Fine.'); await button(page, 'Approve').click();
  await expect.poll(() => s.sent('POST', '/workflow-approvals/a1/decision')[0]?.body).toEqual({decision: 'approve', note: 'Fine.'});
  await expect(page.getByText(/^Ann Example \(ann@example.com\)/)).toBeVisible();
});

test('a decision somebody else took is shown as it is', async ({page}) => {
  const s = await fake(page); await page.goto('index.html#/workflow-runs/w1');
  await button(page, 'Decide: Approve the review').click();
  s.state.refuse = {path: '/workflow-approvals/a1/decision', status: 409, detail: 'This approval was already decided.'};
  await button(page, 'Reject').click(); await expect(page.getByText('This approval was already decided.')).toBeVisible(); await expect(dialog(page)).toHaveCount(0);
});
