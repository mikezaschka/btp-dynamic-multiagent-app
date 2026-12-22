import {test, expect} from '@playwright/test';
import {box, button, choose, dialog, fake, heading, noOverflow, question, shot} from './fake';

const lane = (page: any, title: string) => page.locator('.csLane').filter({hasText: title});

test('the lanes show the order the steps run in', async ({page}, info) => {
  await fake(page); await page.goto('index.html#/workflows');
  await expect(page.getByText('Waiting for a person')).toHaveCount(page.viewportSize()!.width <= 832 ? 1 : 1);
  await noOverflow(page); await shot(page, 'workflows', info.project.name);
  await page.getByRole('link', {name: 'RFP review'}).click();
  await expect(lane(page, 'Main line').locator('cq-item')).toHaveCount(2);
  await expect(lane(page, 'Branch legal').locator('cq-item')).toHaveCount(1);
  await expect(lane(page, 'After the branches').locator('cq-item')).toContainText('Approve the review');
  await expect(page.getByText('3 new per run')).toBeVisible();
  await noOverflow(page); await shot(page, 'workflow', info.project.name);
});

test('saving without a change sends exactly what is stored', async ({page}) => {
  const s = await fake(page), {id, ...stored} = structuredClone(s.d.workflows[0]); await page.goto('index.html#/workflows/5');
  await expect(lane(page, 'Main line')).toBeVisible(); await button(page, 'Save').click();
  await expect.poll(() => s.sent('PUT', '/workflows/5').length).toBe(1);
  const body = s.sent('PUT', '/workflows/5')[0].body, order = (x: any) => [...x].sort((a: any, b: any) => `${a.branch_key} ${a.position}`.localeCompare(`${b.branch_key} ${b.position}`));
  expect({...body, steps: order(body.steps)}).toEqual({...stored, steps: order(stored.steps)});
});

test('steps are added in their lane, moved and removed', async ({page}, info) => {
  const s = await fake(page); await page.goto('index.html#/workflows/5');
  await button(page, 'Add step to Main line').click();
  await choose(page, 'Kind of step', /^Condition/); await button(page, 'Add rule').click();
  await box(page, 'Value').fill('urgent'); await choose(page, 'Then', 'Stop here');
  await shot(page, 'step-condition', info.project.name); await button(page, 'Add').click();
  // Before the step that lists the items: that one ends the main line.
  await expect(lane(page, 'Main line').locator('cq-item').nth(1)).toContainText('Condition');
  await expect(lane(page, 'Main line').locator('cq-item').nth(2)).toContainText('Lists the items');
  await button(page, 'Actions for step 2, Condition').click(); await page.getByRole('menuitem', {name: 'Move up'}).click();
  await expect(lane(page, 'Main line').locator('cq-item').first()).toContainText('Condition');
  await button(page, 'Add step to Branch legal').click(); await choose(page, 'Kind of step', /^Question/);
  await box(page, 'Title').fill('Cost centre'); await box(page, 'Question').fill('Which one?'); await button(page, 'Add').click();
  await button(page, 'Save').click(); await expect.poll(() => s.sent('PUT', '/workflows/5').length).toBe(1);
  const steps = s.sent('PUT', '/workflows/5')[0].body.steps;
  expect(steps.filter((x: any) => !x.branch_key).map((x: any) => [x.kind, x.position])).toEqual([['condition', 1], ['agent', 2], ['agent', 3], ['approval', 4]]);
  expect(steps.find((x: any) => x.kind === 'condition').config.rules).toEqual([{when: {source: 'text', field: '', op: 'contains', value: 'urgent', case_sensitive: false}, then: {action: 'stop', output: ''}}]);
  expect(steps.find((x: any) => x.kind === 'input')).toMatchObject({branch_key: 'legal', position: 2, config: {title: 'Cost centre', question: 'Which one?', expires_after_hours: 168}});
});

test('a wrong step is named by its lane', async ({page}) => {
  const s = await fake(page); await page.goto('index.html#/workflows/5');
  await button(page, 'Edit step 1, Approval').click(); await box(page, 'Title').fill(''); await button(page, 'Apply').click();
  await button(page, 'Save').click();
  await expect(page.getByText(/^After the branches, step 1 \(Approval\): /)).toBeVisible();
  expect(s.sent('PUT', '/workflows/5')).toHaveLength(0);
});

test('a renamed branch keeps its steps, a deleted one takes them along', async ({page}) => {
  const s = await fake(page); await page.goto('index.html#/workflows/5');
  await button(page, 'Edit branch legal').click(); await box(page, 'Key').fill('contract'); await button(page, 'Apply').click();
  await expect(lane(page, 'Branch contract').locator('cq-item')).toHaveCount(1);
  await button(page, 'Add branch').click(); await box(page, 'Key').fill('contract'); await dialog(page).getByRole('button', {name: 'Add'}).click();
  await expect(page.getByText('There is a branch with this key.')).toBeVisible(); await dialog(page).getByRole('button', {name: 'Cancel'}).click();
  await button(page, 'Delete branch contract').click(); await expect(question(page)).toContainText('Its step goes with it.');
  await question(page).getByRole('button', {name: 'Delete'}).click(); await expect(lane(page, 'Branch contract')).toHaveCount(0);
  await button(page, 'Save').click(); await expect.poll(() => s.sent('PUT', '/workflows/5')[0]?.body.steps.length).toBe(3);
});

test('a new workflow is created, run and seen', async ({page}, info) => {
  const s = await fake(page); await page.goto('index.html#/workflows/new');
  await box(page, 'Name').fill('Daily check'); await page.getByRole('tab', {name: 'Steps'}).click();
  await button(page, 'Add step to Main line').click(); await dialog(page).getByRole('button', {name: 'Add'}).click();
  await expect(page.getByText('Choose an agent.')).toBeVisible();
  await choose(page, 'Agent', 'invoice-agent'); await box(page, 'What to do').fill('Check it.'); await dialog(page).getByRole('button', {name: 'Add'}).click();
  await button(page, 'Save').click(); await expect.poll(() => s.sent('POST', '/workflows')[0]?.body).toMatchObject({name: 'Daily check', enabled: true, branches: [], steps: [{agent_name: 'invoice-agent', position: 1}]});
  await expect(heading(page, 'Daily check')).toBeVisible(); await button(page, 'Run now').click();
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
