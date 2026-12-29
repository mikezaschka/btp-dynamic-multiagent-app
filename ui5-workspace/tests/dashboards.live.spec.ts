import {test, expect} from '@playwright/test';
// On the real routes with a scripted model: python tests/e2e/dashboards_stream_server.py, then DASHBOARDS_LIVE=http://127.0.0.1:7936.
const LIVE = process.env.DASHBOARDS_LIVE || '';
test.skip(!LIVE, 'needs DASHBOARDS_LIVE');

test('from a question to a saved dashboard with new data', async ({page, request}) => {
  test.setTimeout(90000);
  const button = (name: string | RegExp) => page.getByRole('button', {name, exact: typeof name === 'string'});
  await page.goto(`${LIVE}/workspace/`);
  await page.locator('cq-prompt-input').getByRole('textbox').fill('Make a dashboard of the open items'); await button('Send').click();
  await button(/open-items/).first().click({timeout: 20000});
  await expect(page.locator('cq-tile')).toContainText('23');
  await button('Save this dashboard').click();
  const dialog = page.locator('cq-dialog[id$="dashboardForm--form"]'), title = `Items ${Date.now()}`;
  await dialog.getByRole('textbox', {name: 'Title'}).fill(title);
  // The writer may write, so it is not offered.
  await dialog.locator('cq-select').first().click(); await expect(page.getByRole('option', {name: /writer/})).toHaveCount(0); await page.getByRole('option', {name: /reporter/}).click();
  await dialog.getByRole('button', {name: 'Save', exact: true}).click();
  await page.locator('cq-toaster').getByRole('button', {name: 'Open', exact: true}).click();
  await expect(page.locator('cq-heading:visible').filter({hasText: title})).toBeVisible(); await expect(page.locator('cq-tile')).toContainText('23');
  await button('Refresh').click(); await expect(page.getByText('Dashboard refreshed.')).toBeVisible({timeout: 20000}); await expect(page.locator('cq-tile')).not.toHaveAttribute('value', '23');
  const edit = async (prompt: string) => { await page.locator('cq-button[id$="dashboards--moreButton"]').click(); await page.getByRole('menuitem', {name: 'Edit'}).click(); await page.getByRole('textbox', {name: 'What the agent should get'}).fill(prompt); await dialog.getByRole('button', {name: 'Save', exact: true}).click(); await expect(dialog.getByRole('textbox', {name: 'Title'})).toBeHidden(); };
  const kept = await page.locator('cq-tile').textContent();
  for (const [prompt, said] of [['text only', 'The agent answered without data.'], ['bad data', 'did not return the data in the expected form'], ['slow one', 'It took longer than 5 minutes']]) {
    await edit(prompt); await button('Refresh').click(); await expect(page.getByText(said)).toBeVisible({timeout: 25000}); expect(await page.locator('cq-tile').textContent()).toBe(kept);
  }
  const id = page.url().split('/').at(-1)!, ledger = await (await request.get(`${LIVE}/_e2e/ledger?dashboard=${id}`)).json();
  expect(ledger.rows.length).toBeGreaterThan(0);
  await page.locator('cq-button[id$="dashboards--moreButton"]').click(); await page.getByRole('menuitem', {name: 'Delete'}).click(); await page.locator('cq-alert-dialog').filter({hasText: 'Delete this dashboard?'}).getByRole('button', {name: 'Delete', exact: true}).click();
  await expect(page).toHaveURL(/#\/dashboards$/); await expect(page.locator('cq-item.wsDashboardRow').filter({hasText: title})).toHaveCount(0);
});
