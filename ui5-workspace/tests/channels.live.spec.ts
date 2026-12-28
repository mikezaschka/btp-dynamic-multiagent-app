import {test, expect, type Browser, type Page} from '@playwright/test';

// Two people on the real routes, queue, worker and stream; only the sign-in and the model are scripted:
//   .venv/bin/python tests/e2e/channels_stream_server.py
//   CHANNELS_LIVE=7935 npx playwright test tests/channels.live.spec.ts
const PORT = process.env.CHANNELS_LIVE || '';
test.skip(!PORT, 'needs tests/e2e/channels_stream_server.py and CHANNELS_LIVE=<its port>');

const button = (page: Page, name: string | RegExp) => page.getByRole('button', {name, exact: typeof name === 'string'});
// With a finger Enter is a new line: the button sends everywhere.
const send = (page: Page) => button(page, 'Send').click();
const field = (page: Page) => page.getByRole('textbox', {name: 'Message to the channel'});
async function sign(browser: Browser, who: string, hash: string) {
  const page = await (await browser.newContext()).newPage();
  await page.goto(`http://${who}.localhost:${PORT}/workspace/${hash}`);
  return page;
}
/** A channel of its own, so the sizes can run side by side. */
async function channel(browser: Browser, name: string) {
  const anna = await sign(browser, 'anna', '#/channels');
  // On every size the list is open where no channel is.
  await expect(button(anna, 'New channel')).toBeVisible();
  await button(anna, 'New channel').click();
  await anna.getByRole('textbox', {name: 'Name', exact: true}).first().fill(name);
  await button(anna, 'Create').click();
  for (const agent of ['Planner', 'Order Desk']) {
    await anna.getByRole('combobox', {name: 'Add an agent'}).click();
    await anna.getByRole('option', {name: new RegExp(`^${agent}`)}).click();
    await expect(button(anna, `Remove ${agent}`)).toBeVisible();
  }
  await button(anna, 'Create a link').click();
  const link = await anna.getByRole('textbox', {name: 'Invite link'}).inputValue();
  await button(anna, 'Done').click();
  const ben = await sign(browser, 'ben', link.slice(link.indexOf('#')));
  await expect(field(ben)).toBeVisible();
  return {anna, ben};
}

test('a question of one person, a hand-off, a confirmation, an answer for both', async ({browser}, info) => {
  const {anna, ben} = await channel(browser, `Orders ${info.project.name} ${Date.now()}`);
  await field(ben).fill('@Planner plan around the order backlog');
  await send(ben);
  await expect(anna.getByText('@Planner plan around the order backlog')).toBeVisible();
  await expect(anna.getByText('Order Desk waits until Ben Carter confirms')).toBeVisible();
  await expect(button(anna, 'Run as me')).toHaveCount(0);
  await button(ben, 'Run as me').click();
  for (const page of [anna, ben]) await expect(page.locator('.wsThread')).toContainText('Example Ltd');
});

test('the owner stops an answer and removes a person', async ({browser}, info) => {
  const {anna, ben} = await channel(browser, `Stop ${info.project.name} ${Date.now()}`);
  await field(ben).fill('@Planner tell me slowly');
  await send(ben);
  await expect(anna.locator('.wsThread')).toContainText('point 1');
  await button(anna, 'Stop Planner').click();
  for (const page of [anna, ben]) await expect(page.getByText('Stopped before the answer was complete.')).toBeVisible();
  await button(anna, /^People:/).click();
  await button(anna, 'Remove Ben Carter').click();
  await anna.locator('cq-alert-dialog').filter({hasText: 'Remove Ben Carter?'}).getByRole('button', {name: 'Remove', exact: true}).click();
  await expect(ben.getByText('You are no longer a member of this channel.')).toBeVisible({timeout: 20000});
});
