import {test, expect} from '@playwright/test';
import {account, button, fake, heading, noOverflow, openSide, shot, small} from './fake';

test('the first page says what needs a person and what ran', async ({page}, info) => {
  await fake(page); await page.goto('index.html'); await expect(heading(page, 'Home')).toBeVisible();
  const needs = page.locator('[id$="--attention"]'); await expect(needs.locator('cq-item')).toHaveCount(1); await expect(needs).toContainText('RFP review, Office chairs, waits for a decision'); // The failed run of invoice-agent was followed by one that worked.
  await expect(page.locator('[id$="--numbers"]')).toContainText('≈ € 3.20'); await expect(page.locator('[id$="--latest"] cq-item')).toHaveCount(3); await noOverflow(page); await shot(page, 'home', info.project.name);
  await needs.getByRole('link').click(); await expect(page).toHaveURL(/workflow-runs\/w1$/);
});

test('an agent whose last run failed, and one that cannot sign in, are named', async ({page}) => {
  await fake(page, d => { d.runs.shift(); d.health.problems = [{agent: 'invoice-agent', server_key: 'x', principal: 'ann@example.com', token_state: 'expired', expires_at: null}]; }); await page.goto('index.html');
  const needs = page.locator('[id$="--attention"]'); await expect(needs).toContainText('invoice-agent failed'); await expect(needs).toContainText('The sign-in has expired for ann@example.com.');
});

test('an empty system shows the first steps, until they are done or hidden', async ({page}, info) => {
  await fake(page, d => { d.agents = []; d.runs = []; d.workflowRuns = []; d.odata = []; d.ina = []; }); await page.goto('index.html');
  await expect(page.getByText('Create an agent')).toBeVisible(); await expect(page.getByText('Nothing needs you now.')).toBeVisible(); await shot(page, 'home-empty', info.project.name);
  await button(page, 'Hide the first steps').click(); await page.reload(); await expect(page.getByText('Nothing needs you now.')).toBeVisible(); await expect(page.getByText('Create an agent')).toHaveCount(0);
});

test('one part that cannot be read leaves the others', async ({page}) => {
  const s = await fake(page); s.state.refuse = {path: '/cost/months', status: 503, detail: 'busy'}; await page.goto('index.html');
  await expect(page.getByText('Could not read the cost. The rest is as it is now.')).toBeVisible(); await expect(page.locator('[id$="--latest"] cq-item')).toHaveCount(3);
});

test('the tour leads through the console, is left with Escape and found again in the menu', async ({page}, info) => {
  await fake(page); await page.goto('index.html'); await button(page, 'Take the tour').click(); const tour = page.locator('cq-tour'), next = tour.getByRole('button', {name: 'Next'});
  await expect(tour).toContainText('What this is for'); await expect(next).toBeFocused();
  for (const [i, name] of ['Build', 'Data sources', 'Runs', 'Finished runs', 'Your account'].entries()) { await page.keyboard.press('Enter'); await expect(tour.getByRole('heading', {name, exact: true})).toBeVisible(); if (i < 1) await shot(page, 'tour', info.project.name); }
  await page.keyboard.press('Enter'); await expect(tour).not.toHaveAttribute('open'); await expect(button(page, 'Take the tour')).toBeFocused();
  if (small(page)) await openSide(page); await account(page).click(); await page.getByRole('menuitem', {name: 'Tour'}).click(); await expect(tour).toContainText('What this is for'); await expect(next).toBeFocused(); await page.keyboard.press('Escape'); await expect(tour).not.toHaveAttribute('open');
});
