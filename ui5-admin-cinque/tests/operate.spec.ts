import {writeFileSync} from 'node:fs';
import {test, expect, type Page} from '@playwright/test';
import {account, agent, box, button, choose, dialog, fake, heading, noOverflow, openSide, question, shot, small, part} from './fake';

test('runs are filtered, and one is read', async ({page}, info) => {
  await fake(page); await page.goto('index.html#/runs');
  await expect(page.getByRole('link', {name: 'invoice-agent'})).toHaveCount(2); await noOverflow(page); await shot(page, 'runs', info.project.name);
  await choose(page, 'Status', 'Succeeded'); await expect(page.getByRole('link', {name: 'invoice-agent'})).toHaveCount(1);
  await page.getByRole('link', {name: 'invoice-agent'}).click();
  await expect(page.locator('cq-detail').filter({hasText: 'Estimated cost'})).toContainText('≈ € 0.04'); await expect(page.getByText('read_invoice')).toBeVisible(); await expect(page.getByText('No access')).toBeVisible();
  // The report is markdown of a model: formatted, but never code of its own.
  await expect(page.getByText('Two invoices are')).toBeVisible(); expect(await page.evaluate(() => (window as any).hacked)).toBeUndefined();
  await noOverflow(page); await shot(page, 'run', info.project.name);
  await button(page, 'Back to runs').click(); await page.getByRole('tab', {name: 'Workflows'}).click();
  await expect(page.getByRole('link', {name: 'RFP review'})).toBeVisible();
});

test('a run that is not there, a failed one and none at all', async ({page}) => {
  await fake(page, d => { d.workflowRuns = []; }); await page.goto('index.html#/runs/r2');
  await expect(page.getByText('TimeoutError: no answer')).toBeVisible();
  await page.goto('index.html#/runs/nope'); await expect(page.getByText('Run not found')).toBeVisible();
  await page.goto('index.html#/workflow-runs'); await expect(page.getByText('Nothing has run yet')).toBeVisible();
});

test('the bell shows finished runs and marks them seen', async ({page}, info) => {
  const s = await fake(page); await page.goto('index.html#/agents'); await openSide(page);
  await button(page, 'Finished runs, 1').click();
  await expect(page.locator('.csBellList').getByText('invoice-agent')).toBeVisible(); await shot(page, 'bell', info.project.name);
  await expect.poll(() => s.sent('POST', '/notifications/seen')[0]?.body).toEqual({up_to: s.d.notifications[0].finished_at});
  await expect(button(page, 'Finished runs')).toBeVisible();
  await page.locator('.csBellList cq-item').click(); await expect(page).toHaveURL(/#\/runs\/r2$/);
});

test('data sources are tested and searched', async ({page}, info) => {
  await fake(page); await page.goto('index.html#/sources');
  await button(page, 'Test Cost centres').click(); await expect(page.getByText('It answered in 120 ms.')).toBeVisible();
  await page.getByRole('searchbox', {name: 'Question'}).fill('budget'); await button(page, 'Search').click();
  await expect(page.getByText('Ranked by words, best first.')).toBeVisible(); await expect(page.getByText('Budget by cost centre')).toBeVisible();
  await noOverflow(page); await shot(page, 'sources', info.project.name);
});

test('settings: the model, the instructions and reload', async ({page}, info) => {
  const s = await fake(page); await page.goto('index.html#/settings');
  await expect(box(page, 'Instructions')).toBeVisible(); await expect(dialog(page).getByRole('button', {name: /^Save/})).toHaveCount(0);
  await choose(page, 'Default model', 'claude-sonnet'); await expect.poll(() => s.sent('PUT', '/model')[0]?.body).toEqual({model_name: 'claude-sonnet'});
  await box(page, 'Instructions').fill('Be brief.'); expect(s.sent('PUT', '/orchestrator')).toHaveLength(0); await page.keyboard.press('Tab'); await expect.poll(() => s.sent('PUT', '/orchestrator')[0]?.body).toEqual({instructions: 'Be brief.'});
  await expect(page.locator('cq-save-status')).toContainText('Saved at'); await noOverflow(page); await shot(page, 'settings', info.project.name);
  await button(page, 'Reload').click(); await expect(page.getByText('Reloaded: 1 of 2 agents are enabled.')).toBeVisible();
  await button(page, 'Restart the application').click(); await question(page).getByRole('button', {name: 'Cancel'}).click(); expect(s.sent('POST', '/restart')).toHaveLength(0);
});

/** Picks a section: from the list, on a phone from the select in its place. */
async function section(page: Page, name: string) {
  if (page.viewportSize()!.width < 600) await choose(page, 'Section', name); else await page.locator('.csSetNav').getByRole('button', {name, exact: true}).click();
}

test('settings open from the user menu, over the page', async ({page}, info) => {
  await fake(page); await page.goto('index.html#/skills'); await openSide(page); await account(page).click();
  await page.getByRole('menuitem', {name: 'Settings'}).click(); await expect(box(page, 'Instructions')).toBeVisible();
  const size = () => dialog(page).locator('dialog').evaluate(async e => { await Promise.all(e.getAnimations().map(a => a.finished)); const {x, y, width, height} = e.getBoundingClientRect(); return {x, y, width, height}; }), before = await size();
  await section(page, 'Appearance'); await expect(page.getByText('Light or dark', {exact: true})).toBeVisible(); await shot(page, 'settings-appearance', info.project.name);
  expect(await size()).toEqual(before); // The dialog does not jump from section to section.
  const root = page.locator('html'), radio = (name: string) => dialog(page).getByRole('radio', {name, exact: true}), theme = () => page.evaluate(() => (window as any).sap.ui.require('sap/ui/core/Theming').getTheme());
  // The six themes of SAP by the names SAP gives them, each with its side.
  for (const [name, id, mode] of [['Morning Horizon', 'sap_horizon', 'light'], ['Evening Horizon', 'sap_horizon_dark', 'dark'], ['Horizon High Contrast Black', 'sap_horizon_hcb', 'dark'], ['Horizon High Contrast White', 'sap_horizon_hcw', 'light'], ['Quartz Light', 'sap_fiori_3', 'light'], ['Quartz Dark', 'sap_fiori_3_dark', 'dark']]) {
    await radio(name).click(); await expect(radio(name)).toBeChecked(); await expect(root).toHaveAttribute('data-look', 'fiori'); await expect(root).toHaveAttribute('data-mode', mode); expect(await theme()).toBe(id);
    await expect(dialog(page).locator('.lookChoice').getByRole('radio', {checked: true})).toHaveCount(1);
  }
  for (const [mode, name] of [['Light', 'Quartz Light'], ['Dark', 'Quartz Dark']]) { await radio(mode).click(); await expect(root).toHaveAttribute('data-mode', mode.toLowerCase()); await expect(radio(name)).toBeChecked(); }
  // The system is followed, and a theme that is what it asks for anyway does not end that.
  await page.emulateMedia({colorScheme: 'light', contrast: 'no-preference'}); await radio('System').click(); await expect(radio('Quartz Light')).toBeChecked(); await radio('Morning Horizon').click(); await expect(radio('System')).toBeChecked();
  await page.emulateMedia({colorScheme: 'dark', contrast: 'more'}); await expect(radio('Horizon High Contrast Black')).toBeChecked(); await page.emulateMedia({colorScheme: 'light', contrast: 'no-preference'}); await expect(radio('Morning Horizon')).toBeChecked();
  await radio('Cinque').click(); await expect(root).toHaveAttribute('data-look', 'cinque');
  await page.keyboard.press('Escape'); await expect(dialog(page)).toHaveCount(0); await expect(page).toHaveURL(/#\/skills$/); await expect(heading(page, 'Skills')).toBeVisible();
  if (!small(page)) await expect(account(page)).toBeFocused();
});

test('settings are found by a word', async ({page}) => {
  test.skip(page.viewportSize()!.width < 600, 'a phone has the select'); await fake(page); await page.goto('index.html#/settings');
  const find = dialog(page).getByRole('searchbox'), rows = page.locator('.csSetNav').getByRole('button', {name: /^(General|Appearance|Model providers|Prices and cost|Source search|Import and export)$/});
  await expect(rows).toHaveCount(6); await find.fill('euro'); await expect(rows).toHaveCount(1); await expect(dialog(page).getByText('Cost by month')).toBeVisible();
  await find.fill('zzz'); await expect(rows).toHaveCount(0); await find.fill(''); await expect(rows).toHaveCount(6);
});

test('settings: closing saves what is typed, and asks only about what cannot be saved', async ({page}) => {
  const s = await fake(page); await page.goto('index.html#/settings'); await box(page, 'Instructions').fill('Half done');
  await page.keyboard.press('Escape'); await expect.poll(() => s.sent('PUT', '/orchestrator')[0]?.body).toEqual({instructions: 'Half done'}); await expect(dialog(page)).toHaveCount(0); await expect(question(page)).toHaveCount(0);
  await page.goto('index.html#/settings?tab=cost'); await box(page, 'Output').first().fill('abc'); await page.keyboard.press('Escape'); await expect(question(page)).toContainText('could not be saved');
  await question(page).getByRole('button', {name: 'Cancel'}).click(); await expect(dialog(page)).toBeVisible(); await expect(box(page, 'Output').first()).toHaveValue('abc');
  await page.keyboard.press('Escape'); await question(page).getByRole('button', {name: 'Discard'}).click(); await expect(dialog(page)).toHaveCount(0);
  expect(s.sent('PUT', '/model-prices')).toHaveLength(0); expect(s.sent('PUT', '/orchestrator')).toHaveLength(1);
});

test('settings: a refused save says so and keeps what was typed', async ({page}) => {
  const s = await fake(page); await page.goto('index.html#/settings'); await expect(box(page, 'Instructions')).toBeVisible();
  s.state.refuse = {path: '/orchestrator', status: 500, detail: 'The database is away'};
  await box(page, 'Instructions').fill('Keep me'); await page.keyboard.press('Tab');
  await expect(page.getByText('The database is away')).toBeVisible(); await expect(page.locator('cq-save-status')).toContainText('Not saved'); await expect(box(page, 'Instructions')).toHaveText('Keep me');
  s.state.refuse = null as any; await box(page, 'Instructions').fill('Keep me now'); await page.keyboard.press('Tab');
  await expect(page.locator('cq-save-status')).toContainText('Saved at'); await expect(page.getByText('The database is away')).toHaveCount(0);
});

test('settings leave what is typed on the page beneath', async ({page}) => {
  await fake(page); await page.goto('index.html#/agents/1'); await part(page, 'Basics'); await box(page, 'Description').fill('Changed here'); await openSide(page); await account(page).click();
  await page.getByRole('menuitem', {name: 'Settings'}).click(); await expect(box(page, 'Instructions').last()).toBeVisible(); await expect(question(page)).toHaveCount(0);
  await page.keyboard.press('Escape'); await expect(dialog(page)).toHaveCount(0); await expect(box(page, 'Description')).toHaveValue('Changed here'); await expect(page).toHaveURL(/#\/agents\/1$/);
});

test('the pages under Data sources', async ({page}, info) => {
  await fake(page); await page.goto('index.html#/agents');
  for (const [name, hash, there] of [['OData services', 'odata-services', 'Old orders'], ['Analytical queries', 'ina-queries', 'Plan against actual'], ['Data catalogue', 'data-catalog', 'Plan against actual']]) {
    await openSide(page); await page.locator('cq-app-shell cq-sidebar').first().getByRole('button', {name, exact: true}).or(page.locator('cq-app-shell cq-sidebar').first().getByRole('link', {name, exact: true})).click();
    await expect(page).toHaveURL(new RegExp(`#/${hash}$`)); await expect(heading(page, name)).toBeVisible(); await expect(page.getByText(there).filter({visible: true}).first()).toBeVisible(); await noOverflow(page); await shot(page, hash, info.project.name);
  }
});

test('settings: a provider key is sent once and never shown', async ({page}, info) => {
  const s = await fake(page); await page.goto('index.html#/settings?tab=models'); const key = page.getByLabel('API key of OpenAI');
  await expect(dialog(page).getByRole('button', {name: /^OpenAI/})).toBeVisible(); await expect(key).toBeHidden(); await shot(page, 'settings-providers', info.project.name);
  await dialog(page).getByRole('button', {name: /^OpenAI/}).click(); await key.fill('sk-test'); await shot(page, 'settings-models', info.project.name); await key.press('Tab');
  await expect.poll(() => s.sent('PUT', '/model-providers/openai')[0]?.body).toEqual({enabled: true, base_url: null, models: ['gpt-5'], api_key: 'sk-test'});
  await expect(key).toHaveValue(''); await noOverflow(page);
  await page.getByRole('switch', {name: 'Offer the models of Anthropic'}).click(); await expect.poll(() => s.sent('PUT', '/model-providers/anthropic')[0]?.body).toEqual({enabled: true, base_url: null, models: []});
  await expect(page.getByLabel('API key of Anthropic')).toBeVisible(); expect(s.sent('PUT', '/model-providers/openai')).toHaveLength(1);
});

test('settings: prices are checked, then saved with their stamp', async ({page}, info) => {
  const s = await fake(page), stamp = s.d.prices.updated_at; await page.goto('index.html#/settings?tab=cost');
  await expect(dialog(page).getByText(/3[.,]20/)).toBeVisible();
  await box(page, 'Output').first().fill('abc'); await page.keyboard.press('Tab'); await expect(page.getByText(/A number from 0/)).toBeVisible(); expect(s.sent('PUT', '/model-prices')).toHaveLength(0);
  await noOverflow(page); await shot(page, 'settings-cost', info.project.name);
  await box(page, 'Output').first().fill('3'); await page.keyboard.press('Tab');
  await expect.poll(() => s.sent('PUT', '/model-prices')[0]?.body).toEqual({expected_updated_at: stamp, capacity_unit_price: '1.10', prices: [{model: 'gpt-5', input_rate: '0.5', output_rate: '3', cache_read_rate: null}]});
  // A new row waits until it is complete; a removed one comes back with Undo.
  await button(page, 'Add model').click(); await expect(box(page, 'Model')).toHaveCount(3); await box(page, 'Model').last().fill('new-model'); await page.keyboard.press('Tab'); await box(page, 'Input').last().fill('1'); await page.keyboard.press('Tab'); await page.waitForTimeout(200); expect(s.sent('PUT', '/model-prices')).toHaveLength(1);
  await box(page, 'Output').last().fill('2'); await page.keyboard.press('Tab'); await expect.poll(() => s.sent('PUT', '/model-prices')[1]?.body.prices.map((p: any) => p.model)).toEqual(['gpt-5', 'new-model']);
  await button(page, 'Remove new-model').click(); await expect.poll(() => s.sent('PUT', '/model-prices')[2]?.body.prices).toHaveLength(1);
  await button(page, 'Undo removing new-model').click(); await expect.poll(() => s.sent('PUT', '/model-prices')[3]?.body.prices).toHaveLength(2);
});

test('settings: source search', async ({page}) => {
  const s = await fake(page); await page.goto('index.html#/settings?tab=search');
  await expect(page.getByText('None, ranked by words')).toBeVisible(); await expect(button(page, 'Compute vectors now')).toBeDisabled();
  await page.getByRole('switch', {name: 'Rank by meaning'}).click();
  await expect.poll(() => s.sent('PUT', '/data-catalog/embeddings')[0]?.body).toEqual({enabled: false, model: null});
  await page.evaluate(() => { location.hash = '#/runs'; }); await expect(page).toHaveURL(/#\/runs$/); await expect(dialog(page)).toHaveCount(0);
});

test('import says what it opens before it does anything', async ({page}, info) => {
  const s = await fake(page), file = info.outputPath('config.json');
  writeFileSync(file, JSON.stringify({skills: [], agents: [agent({name: 'writer', mcp_servers: [{url: 'builtin:odata', auth_mode: 'destination', oauth: {services: ['cost-centers'], allow_write: true}}]})]}));
  await page.goto('index.html#/settings?tab=config');
  await page.locator('cq-file-upload input[type=file]').setInputFiles(file);
  await expect(page.getByText('In this file: 1 agent.')).toBeVisible();
  await button(page, 'Import').click(); await expect(question(page)).toContainText('writer (cost-centers)'); await shot(page, 'import', info.project.name);
  expect(s.sent('POST', '/import')).toHaveLength(0);
  await question(page).getByRole('button', {name: 'Import'}).click(); await expect(page.getByText('Imported: 1 agent.')).toBeVisible();
  const download = page.waitForEvent('download'); await button(page, 'Download the configuration').click(); expect((await download).suggestedFilename()).toMatch(/^agents-.*\.json$/);
});

test('an ended session and a missing role say so', async ({page}) => {
  const s = await fake(page); await page.goto('index.html#/agents'); await expect(page.getByRole('link', {name: 'invoice-agent'})).toBeVisible();
  s.state.refuse = {path: '/skills', status: 401, detail: 'Not signed in'};
  await page.evaluate(() => { location.hash = '#/skills'; }); await expect(page.getByText('Your session has ended')).toBeVisible();
  s.state.refuse = {path: '/workflows', status: 403, detail: 'Admin scope required'};
  await page.evaluate(() => { location.hash = '#/workflows'; }); await expect(page.getByText('Administration needs the role Agent Admin.')).toBeVisible();
});

test('a short phone: the save button stays in reach', async ({page}, info) => {
  test.skip(!small(page), 'phones only');
  await page.setViewportSize({width: 375, height: 560}); await fake(page); await page.goto('index.html#/agents/1');
  await expect(page.getByText('Hands tasks to', {exact: true})).toBeVisible(); await part(page, 'Basics'); await box(page, 'Description').fill('Changed.'); await page.locator('.csDesk').evaluate(e => { e.scrollTop = 900; });
  await expect(button(page, 'Save')).toBeInViewport(); await noOverflow(page); await shot(page, 'short', info.project.name);
  expect(await heading(page, 'invoice-agent').count()).toBe(1);
});
