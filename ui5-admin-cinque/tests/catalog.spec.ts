import {test, expect, type Page} from '@playwright/test';
import {box, button, choose, dialog, fake, heading, noOverflow, question, shot, small} from './fake';

const SOURCE = 'index.html#/data-catalog/odata:cost-centers';
const yes = (page: Page, name: string) => question(page).getByRole('button', {name, exact: true});

test('sources are listed by kind, found and opened', async ({page}, info) => {
  await fake(page); await page.goto('index.html#/data-catalog');
  await expect(page.getByText('OData services (1)')).toBeVisible(); await expect(page.getByText('Analytical queries (1)')).toBeVisible(); await expect(page.getByText('4 entries, 50% described')).toBeVisible(); await noOverflow(page); await shot(page, 'catalog-list', info.project.name);
  await page.getByRole('searchbox', {name: 'Search the data catalogue'}).fill('plan'); await expect(page.getByRole('link', {name: /Cost centres/})).toHaveCount(0);
  await page.getByRole('link', {name: /Plan against actual/}).click(); await expect(heading(page, 'Plan against actual')).toBeVisible();
  if (small(page)) { await button(page, 'Back to the data catalogue').click(); await expect(page.getByRole('link', {name: /Plan against actual/})).toBeFocused(); }
});

test('what agents are told is written in a dialog, and only what differs is sent', async ({page}, info) => {
  const s = await fake(page); await page.goto(SOURCE); await expect(page.getByText('Budget and spend.')).toBeVisible(); await noOverflow(page); await shot(page, 'catalog-open', info.project.name);
  await button(page, 'Edit what agents are told').click(); await box(page, 'Other words').fill('KST\n\n Kostenstelle '); await box(page, 'Example questions').fill('Who is over budget, and why?'); await shot(page, 'catalog-hints', info.project.name);
  await dialog(page).getByRole('button', {name: 'Save', exact: true}).click(); await expect(dialog(page)).toHaveCount(0);
  expect(s.sent('PUT', '/data-catalog/nodes/1/hints')[0].body).toEqual({synonyms: ['KST', 'Kostenstelle'], examples: ['Who is over budget, and why?']}); await expect(page.getByText('KST, Kostenstelle')).toBeVisible();
  // Closed with something typed, it asks; a refusal names its field and keeps the dialog.
  await button(page, 'Edit what agents are told').click(); await box(page, 'Name for people').fill('X'); await page.keyboard.press('Escape'); await yes(page, 'Cancel').click(); await expect(box(page, 'Name for people')).toHaveValue('X');
  s.state.refuse = {path: '/data-catalog/nodes/1/hints', status: 422, detail: 'label: must be longer'}; await dialog(page).getByRole('button', {name: 'Save', exact: true}).click(); await expect(dialog(page).getByText('must be longer')).toBeVisible();
});

test('a field is closed for agents at once, and opened again when that is refused', async ({page}) => {
  const s = await fake(page); await page.goto(SOURCE); await page.getByRole('button', {name: /^Centres/}).click();
  const budget = page.getByRole('switch', {name: 'Agents may read Budget'}); await expect(budget).toBeChecked(); await budget.click(); await expect.poll(() => s.sent('PUT', '/data-catalog/nodes/4/hints').map(c => c.body)).toEqual([{readable: false}]);
  await expect(page.getByText('Entity set, 1 of 2 readable, Centers')).toBeVisible(); await expect(dialog(page)).toHaveCount(0);
  s.state.refuse = {path: '/data-catalog/nodes/4/hints', status: 422, detail: 'readable: is not registered as readable'}; await budget.click(); await expect(page.getByText('readable: is not registered as readable')).toBeVisible(); await expect(budget).not.toBeChecked();
});

test('links are added and removed; one an import made stays', async ({page}, info) => {
  const s = await fake(page); await page.goto(SOURCE); await expect(page.getByText('Same object, by name')).toBeVisible(); await expect(button(page, /^Remove the link/)).toHaveCount(0);
  await button(page, 'Add a link').click(); await expect(dialog(page).getByRole('button', {name: 'Add', exact: true})).toBeDisabled(); await choose(page, 'How they belong together', 'The first adds up the second');
  await dialog(page).locator('cq-item').filter({hasText: 'Plan query'}).click(); await shot(page, 'catalog-link', info.project.name); await dialog(page).getByRole('button', {name: 'Add', exact: true}).click(); await expect(dialog(page)).toHaveCount(0);
  expect(s.sent('POST', '/data-catalog/edges')[0].body).toEqual({from_id: 2, to_id: 12, kind: 'aggregates'});
  await button(page, /^Remove the link/).click(); await yes(page, 'Remove').click(); await expect.poll(() => s.sent('DELETE', '/data-catalog/edges/50').length).toBe(1); await expect(button(page, /^Remove the link/)).toHaveCount(0);
});

test('a question is tried for one agent', async ({page}) => {
  const s = await fake(page); await page.goto(SOURCE); await page.getByRole('searchbox', {name: 'Question'}).fill('budget'); await choose(page, 'Where to search', 'Sources of invoice-agent'); await button(page, 'Search').click();
  await expect(page.getByText('best first')).toBeVisible(); expect(s.sent('POST', '/data-catalog/search')[0].body).toEqual({question: 'budget', agent: 'invoice-agent'});
});

const line = (page: Page) => page.locator('cq-flow-link');
const block = (page: Page, text: string) => page.getByRole('group', {name: new RegExp(`^${text}`)}).last();
/** Draws a line from the right edge of one block to the middle of another. */
async function draw(page: Page, from: string, to: string) {
  const a = (await block(page, from).boundingBox())!, b = (await block(page, to).boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.move(a.x + a.width - 1, a.y + a.height / 2, {steps: 4}); await page.mouse.down(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, {steps: 8}); await page.mouse.up();
}
const settled = (page: Page) => page.waitForTimeout(900); // The view glides after a panel opened or closed.

test('the map is what the catalogue opens with, and a source stands in its place until it is closed', async ({page}, info) => {
  await fake(page); await page.goto('index.html#/data-catalog');
  if (small(page)) { await expect(page.locator('cq-flow')).toHaveCount(0); await button(page, 'Show the map').click(); await expect(page).toHaveURL(/data-catalog\/map$/); }
  await expect(page.locator('cq-flow-node')).toHaveCount(2); await expect(line(page)).toHaveCount(1); await noOverflow(page);
  // Opened from the list the map slides in, and still stands in the middle of its place.
  await expect.poll(() => page.evaluate(() => { const place = document.querySelector('cq-flow')!.getBoundingClientRect(), all = [...document.querySelectorAll('cq-flow-node')].map(n => n.getBoundingClientRect()); return Math.abs((Math.min(...all.map(b => b.left)) + Math.max(...all.map(b => b.right))) / 2 - (place.left + place.right) / 2) < 40; })).toBe(true);
  await shot(page, 'catalog-map', info.project.name);
  await button(page, 'Open Cost centres').click(); await expect(page).toHaveURL(/data-catalog\/odata(:|%3A)cost-centers$/); await expect(heading(page, 'Cost centres')).toBeVisible();
  if (small(page)) return;
  await button(page, 'Close, back to the map').click(); await expect(page).toHaveURL(/data-catalog$/); await expect(page.locator('cq-flow-node')).toHaveCount(2);
  await page.getByRole('searchbox', {name: 'Search the map'}).fill('budget'); await expect(page.locator('cq-flow-node')).toHaveCount(1);
});

test('a line drawn on the map is a link at once; it is changed, turned, removed and taken back', async ({page}, info) => {
  test.skip(small(page), 'Drawn with a pointer; the next test is the way without one.');
  const s = await fake(page), posts = () => s.sent('POST', '/data-catalog/edges').map(c => c.body), drops = () => s.sent('DELETE', '/data-catalog/edges/50').length;
  await page.goto('index.html#/data-catalog'); await expect(line(page)).toHaveCount(1); await settled(page);
  await draw(page, 'Centres', 'Plan query'); await expect(line(page)).toHaveCount(2); expect(posts()).toEqual([{from_id: 12, to_id: 2, kind: 'aggregates'}]); // A query adds up what an entity set holds, whichever way it is drawn.
  await expect(page.getByText('Plan query adds up Centres.')).toBeVisible(); await settled(page); await shot(page, 'catalog-map-link', info.project.name);
  await button(page, 'Turn around').click(); await expect(page.getByText('Centres adds up Plan query.')).toBeVisible(); expect(posts()[1]).toEqual({from_id: 2, to_id: 12, kind: 'aggregates'}); expect(drops()).toBe(1);
  await button(page, 'Remove').click(); await expect(line(page)).toHaveCount(1); expect(drops()).toBe(2);
  await page.locator('cq-flow').getByRole('button', {name: 'Undo'}).click(); await expect(line(page)).toHaveCount(2); await expect(page.getByText('Centres adds up Plan query.')).toBeVisible();
  // Drawn once more it is the line that is there already.
  await settled(page); await draw(page, 'Centres', 'Plan query'); await expect(page.getByText('Link', {exact: true}).first()).toBeVisible(); expect(posts()).toHaveLength(3);
});

test('a link that is refused leaves the map as it was, and says why', async ({page}) => {
  test.skip(small(page), 'Drawn with a pointer.');
  const s = await fake(page); await page.goto('index.html#/data-catalog'); await expect(line(page)).toHaveCount(1); await settled(page);
  s.state.refuse = {path: '/data-catalog/edges', status: 409, detail: 'The two nodes are already linked'}; await draw(page, 'Centres', 'Plan query');
  await expect(page.getByText('The two nodes are already linked')).toBeVisible(); await expect(line(page)).toHaveCount(1); await expect(page.locator('cq-flow').getByRole('button', {name: 'Undo'})).toBeDisabled();
});

test('two entries of one source are not linked', async ({page}, info) => {
  test.skip(small(page), 'Drawn with a pointer.');
  const s = await fake(page, d => { d.catalog.nodes.push({...d.catalog.nodes[1], id: 5, name: 'Items', label: 'Items'}); }); await page.goto('index.html#/data-catalog'); await expect(page.locator('cq-flow-node')).toHaveCount(3); await settled(page);
  // While the line is drawn, what it cannot end at is pale and says so.
  await block(page, 'Centres').getByRole('button', {name: /^Connect .*Right edge/}).focus(); await page.keyboard.press('Enter'); await expect(block(page, 'Items')).toHaveAttribute('aria-disabled', 'true'); await expect(block(page, 'Plan query')).not.toHaveAttribute('aria-disabled', 'true'); await shot(page, 'catalog-map-drawing', info.project.name); await page.keyboard.press('Escape');
  await draw(page, 'Centres', 'Items'); await settled(page); expect(s.sent('POST', '/data-catalog/edges')).toHaveLength(0);
});

test('an entry of the map is described and linked without drawing', async ({page}, info) => {
  const s = await fake(page); await page.goto(`index.html#/data-catalog${small(page) ? '/map' : ''}`); await expect(line(page)).toHaveCount(1); await settled(page);
  await block(page, 'Centres').focus(); await page.keyboard.press('Enter'); await expect(page.getByText('Entity set of Cost centres')).toBeVisible(); await expect(button(page, 'Link to…')).toBeVisible(); await settled(page); await shot(page, 'catalog-map-entry', info.project.name);
  await button(page, 'Describe').click(); await box(page, 'Use it for').fill('Who may spend what.'); await dialog(page).getByRole('button', {name: 'Save', exact: true}).click(); await expect(dialog(page)).toHaveCount(0); expect(s.sent('PUT', '/data-catalog/nodes/2/hints')[0].body).toEqual({purpose: 'Who may spend what.'}); await expect(page.getByText('Who may spend what.')).toBeVisible();
  await button(page, 'Link to…').click(); await choose(page, 'How they belong together', 'The first adds up the second'); await dialog(page).locator('cq-item').filter({hasText: 'Plan query'}).click(); await dialog(page).getByRole('button', {name: 'Add', exact: true}).click(); await expect(dialog(page)).toHaveCount(0);
  expect(s.sent('POST', '/data-catalog/edges')[0].body).toEqual({from_id: 2, to_id: 12, kind: 'aggregates'}); await expect(line(page)).toHaveCount(2);
});

test('a source is put somewhere else, stays there, and is put back in order', async ({page}) => {
  test.skip(small(page), 'Moved with a pointer.');
  await fake(page); await page.goto('index.html#/data-catalog'); await expect(line(page)).toHaveCount(1); await settled(page); await expect(button(page, 'Tidy up')).toHaveCount(0);
  const at = () => page.evaluate(() => [...document.querySelectorAll('cq-flow-node')].map((n: any) => [n.x, n.y])), before = await at();
  await block(page, 'Centres').focus(); await page.keyboard.press('ArrowDown'); await expect(button(page, 'Tidy up')).toBeVisible(); const moved = await at(); expect(moved).not.toEqual(before);
  await page.reload(); await expect(line(page)).toHaveCount(1); expect(await at()).toEqual(moved);
  await button(page, 'Tidy up').click(); await expect.poll(at).toEqual(before); await expect(button(page, 'Tidy up')).toHaveCount(0);
});

test('an agent that cannot reach a system is named', async ({page}, info) => {
  await fake(page, d => { d.health.destinations = [{agent: 'invoice-agent', server_key: 'builtin:odata', service: 'cost-centers', destination: 'S4', state: 'error', error: 'Not found (not_found).'}]; }); await page.goto('index.html#/agents');
  await expect(page.getByText('invoice-agent cannot reach everything it uses.')).toBeVisible(); await shot(page, 'agents-trouble', info.project.name); await button(page, 'Show the agents that cannot reach a system').click(); await expect(page.getByText('Disabled (1)')).toHaveCount(0);
  await page.getByRole('link', {name: /^invoice-agent/}).click(); await expect(page.getByText('The destination S4 does not work. Not found (not_found).')).toBeVisible();
});

test('a service comes from a file onto the page of a new one', async ({page}) => {
  const s = await fake(page); await page.goto('index.html#/odata-services');
  const from = async (value: unknown) => { const chooser = page.waitForEvent('filechooser'); await button(page, 'More ways to add a service').click(); await page.getByRole('menuitem', {name: 'New service from a file'}).click(); await (await chooser).setFiles({name: 'service.json', mimeType: 'application/json', buffer: Buffer.from(typeof value === 'string' ? value : JSON.stringify(value))}); };
  await from('no json'); await expect(page.getByText('The file is not valid JSON.')).toBeVisible();
  const {definition, kind, title, purpose, not_for, destination, user_context, odata_version, service_path} = s.d.odata[0]; await from({name: 'budget', definition, kind, title, purpose, not_for, destination, user_context, odata_version, service_path});
  await expect(page.getByText('Read from the file, not saved yet.')).toBeVisible(); await expect(box(page, 'Name')).toHaveValue('budget'); await expect(page.getByRole('switch', {name: 'Enabled'})).not.toBeChecked(); // The file does not say that it is on.
  await button(page, 'Create').click(); await expect(question(page).or(page.getByText(/created/)).first()).toBeVisible(); if (await question(page).count()) await yes(page, 'Create').click();
  await expect.poll(() => s.sent('POST', '/odata/services').map(c => [c.body.name, c.body.enabled])).toEqual([['budget', false]]);
});

test('an embedding model is deployed after a question that names the cost', async ({page}, info) => {
  const s = await fake(page, d => { d.embeddings.available = [{model: 'text-embedding-3-large', versions: ['1']}]; d.embeddings.aicore_error = null; }); await page.goto('index.html#/settings?tab=search');
  await button(page, 'Deploy the model').click(); await expect(question(page)).toContainText('AI Core bills for the deployment'); await expect(question(page)).toContainText('resource group default'); await shot(page, 'deploy', info.project.name); await yes(page, 'Cancel').click(); expect(s.sent('POST', '/data-catalog/embeddings/deploy')).toHaveLength(0);
  await button(page, 'Deploy the model').click(); await yes(page, 'Deploy').click(); await expect.poll(() => s.sent('POST', '/data-catalog/embeddings/deploy').map(c => c.body)).toEqual([{model: 'text-embedding-3-large'}]); await expect(button(page, 'Deploy the model')).toHaveCount(0);
});
