import {test, expect} from '@playwright/test';
import {account, agent, box, button, choose, dialog, fake, heading, noOverflow, openSide, question, shot, small} from './fake';

test('the list shows, searches and filters agents', async ({page}, info) => {
  await fake(page); await page.goto('index.html');
  await expect(page.getByRole('link', {name: 'invoice-agent'})).toBeVisible();
  await expect(page.getByRole('link', {name: 'reviewer'})).toBeVisible();
  await noOverflow(page); await shot(page, 'agents', info.project.name);
  await page.getByRole('searchbox', {name: 'Search agents'}).fill('bids');
  await expect(page.getByRole('link', {name: 'invoice-agent'})).toHaveCount(0);
  await page.getByRole('searchbox', {name: 'Search agents'}).fill('nothing like it');
  await expect(page.getByText('No agent matches')).toBeVisible();
  await page.getByRole('searchbox', {name: 'Search agents'}).fill('');
  await choose(page, 'Show', 'Disabled');
  await expect(page.getByRole('link', {name: 'reviewer'})).toBeVisible();
  await expect(page.getByRole('link', {name: 'invoice-agent'})).toHaveCount(0);
});

test('a change is saved whole and nothing else changes', async ({page}, info) => {
  const s = await fake(page), before = agent(); await page.goto('index.html#/agents/1');
  await box(page, 'Description').fill('Checks every invoice.'); await shot(page, 'agent-general', info.project.name);
  await button(page, 'Save').click();
  await expect(page.getByText('invoice-agent saved and active.')).toBeVisible();
  const {id, mcp_url, auth_mode, created_at, updated_at, ...body} = before;
  expect(s.sent('PUT', '/agents/1')[0].body).toEqual({...body, description: 'Checks every invoice.'});
  // Saved: leaving asks nothing.
  await button(page, 'Back to agents').click();
  await expect(heading(page, 'Agents')).toBeVisible();
});

test('every tab fits and shows what is stored', async ({page}, info) => {
  await fake(page); await page.goto('index.html#/agents/1');
  for (const [tab, seen] of [['Tools', 'tools.hana.ondemand.com'], ['Skills and peers', 'How we write.'], ['Access', 'Share its tools'], ['Automation', 'Other applications may call it'], ['Deep work', 'Gives it a plan, a scratchpad and sub-agents for long tasks.'], ['Activity', 'Workflow RFP review, 2 steps']]) {
    await page.getByRole('tab', {name: new RegExp(`^${tab}`)}).click();
    await expect(page.getByText(seen).first()).toBeVisible(); await noOverflow(page); await shot(page, `agent-${tab.split(' ')[0].toLowerCase()}`, info.project.name);
  }
  await expect(button(page, 'Sign in')).toBeVisible();
  await expect(page.getByText('TimeoutError: no answer')).toBeVisible();
});

test('unsaved changes are kept unless the reader discards them', async ({page}) => {
  await fake(page); await page.goto('index.html'); await page.getByRole('link', {name: 'invoice-agent'}).click();
  await box(page, 'Name').fill('renamed'); await page.goBack();
  await expect(question(page)).toBeVisible();
  await button(page, 'Cancel').click();
  await expect(box(page, 'Name')).toHaveValue('renamed'); expect(page.url()).toContain('#/agents/1');
  await button(page, 'Back to agents').click(); await button(page, 'Discard').click();
  await expect(page.getByRole('link', {name: 'invoice-agent'})).toBeVisible();
});

test('a tool is added, edited and removed; a stored secret stays', async ({page}, info) => {
  const s = await fake(page); await page.goto('index.html#/agents/2');
  await page.getByRole('tab', {name: /^Tools/}).click();
  await button(page, 'Edit sign.example.com').click();
  await expect(page.getByText('A secret is stored. Leave this empty to keep it.')).toBeVisible();
  await box(page, 'Client ID').fill('c2'); await shot(page, 'tool-oauth', info.project.name); await button(page, 'Apply').click();
  await button(page, /^Remove Jira/).click();
  await button(page, 'Add tool').click();
  await choose(page, 'Kind of tool', /^OData services/);
  await button(page, 'Add').click();
  await expect(dialog(page).getByText('Select at least one OData service.')).toBeVisible();
  await choose(page, 'Services this agent may use', /^Cost centres/); await page.keyboard.press('Escape');
  await page.getByRole('switch', {name: 'Allow writes'}).click();
  await shot(page, 'tool-odata', info.project.name);
  await button(page, 'Add').click();
  await expect(dialog(page)).toHaveCount(0);
  await button(page, 'Save').click();
  // More rights are asked about, with what exactly they open.
  await expect(question(page)).toContainText('Cost centres: Centres (create)');
  await shot(page, 'agent-rights', info.project.name);
  expect(s.sent('PUT', '/agents/2')).toHaveLength(0);
  await question(page).getByRole('button', {name: 'Save'}).click();
  await expect.poll(() => s.sent('PUT', '/agents/2').length).toBe(1);
  const servers = s.sent('PUT', '/agents/2')[0].body.mcp_servers;
  expect(servers).toHaveLength(2);
  expect(servers[0].oauth).toMatchObject({client_id: 'c2', has_client_secret: true}); expect(servers[0].oauth.client_secret || '').toBe('');
  expect(servers[1]).toEqual({url: 'builtin:odata', auth_mode: 'destination', oauth: {services: ['cost-centers'], allow_write: true}});
});

test('SAP HANA: all schemas needs Allow SELECT, and both are asked about', async ({page}) => {
  const s = await fake(page, d => { d.agents[1].expose_chat = false; }); await page.goto('index.html#/agents/2');
  await page.getByRole('tab', {name: /^Tools/}).click(); await button(page, 'Add tool').click();
  await choose(page, 'Kind of tool', /^SAP HANA/);
  const all = page.getByRole('switch', {name: /all schemas/i}), one = page.getByRole('switch', {name: /^Allow SELECT on monitoring/i});
  await expect(all).toBeDisabled();
  await dialog(page).locator('cq-textarea textarea').fill('prod HANA_PROD');
  await one.click(); await all.click(); await expect(all).toBeChecked();
  await one.click(); await expect(all).not.toBeChecked(); await one.click();
  await button(page, 'Add').click(); await button(page, 'Save').click();
  await expect(question(page)).toContainText('its own SELECT on the monitoring views (prod)');
  await question(page).getByRole('button', {name: 'Save'}).click();
  await expect.poll(() => s.sent('PUT', '/agents/2')[0]?.body.mcp_servers.at(-1).oauth).toMatchObject({systems: [{name: 'prod', destination: 'HANA_PROD'}], allow_select: true});
  expect(s.sent('PUT', '/agents/2')[0].body.mcp_servers.at(-1).oauth.allow_select_all).not.toBe(true);
});

test('every kind of tool opens its form', async ({page}) => {
  test.setTimeout(60000);
  await fake(page); await page.goto('index.html#/agents/1');
  await page.getByRole('tab', {name: /^Tools/}).click(); await button(page, 'Add tool').click();
  const kinds = await page.evaluate(() => (document.querySelector('cq-dialog cq-select') as any).querySelectorAll('cq-select-option').length);
  expect(kinds).toBeGreaterThan(14);
  for (let i = 0; i < kinds; i++) {
    await page.getByRole('combobox', {name: 'Kind of tool'}).click();
    await page.getByRole('option').nth(i).click();
    // A field without a name is one nobody can use with a screen reader.
    const unnamed = await page.evaluate(() => [...document.querySelectorAll('cq-dialog[open] cq-field')].filter(f => (f as HTMLElement).offsetParent && !(f as any).label).length);
    expect(unnamed).toBe(0);
  }
  await expect(dialog(page).locator('cq-field').first()).toBeVisible();
});

test('a new agent needs a name and a tool, and a refusal shows its place', async ({page}) => {
  const s = await fake(page); await page.goto('index.html'); await button(page, 'New agent').click();
  await button(page, 'Save').click(); await expect(page.getByText('Give the agent a name.').first()).toBeVisible();
  await expect(page.getByText('Write instructions for the agent.').first()).toBeVisible();
  await box(page, 'Name').fill('new-one'); await box(page, 'Description').fill('Tries things.'); await box(page, 'Instructions').fill('Be brief.'); await button(page, 'Save').click();
  await expect(page.getByRole('tab', {name: /^Tools/})).toHaveAttribute('aria-selected', 'true');
  await button(page, 'Add tool').click(); await box(page, 'Address').fill('https://x.hana.ondemand.com/mcp'); await button(page, 'Add').click();
  s.state.refuse = {path: '/agents', method: 'POST', status: 422, detail: [{loc: ['body', 'api_slug'], msg: 'Value error, is taken', type: 'value_error'}]};
  await button(page, 'Save').click();
  await expect(page.getByRole('tab', {name: 'Automation'})).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText(/is taken/).first()).toBeVisible();
  s.state.refuse = undefined; await button(page, 'Save').click();
  await expect(page).toHaveURL(/#\/agents\/102$/); await expect(heading(page, 'new-one')).toBeVisible();
});

test('duplicate leaves out the slug; delete asks first', async ({page}) => {
  const s = await fake(page); await page.goto('index.html');
  await button(page, 'Actions for invoice-agent').click(); await page.getByRole('menuitem', {name: 'Duplicate'}).click();
  await expect(box(page, 'Name')).toHaveValue('invoice-agent-copy');
  await button(page, 'Save').click(); await expect.poll(() => s.sent('POST', '/agents')[0]?.body).toMatchObject({name: 'invoice-agent-copy', api_slug: '', expose_api: false});
  await button(page, 'Back to agents').click();
  await button(page, 'Actions for reviewer').click(); await page.getByRole('menuitem', {name: 'Delete'}).click();
  expect(s.sent('DELETE', '/agents/2')).toHaveLength(0);
  await question(page).getByRole('button', {name: 'Delete'}).click(); await expect(page.getByRole('link', {name: 'reviewer'})).toHaveCount(0);
});

test('a save that is not active yet says so', async ({page}) => {
  const s = await fake(page); s.state.reload_failed = true; await page.goto('index.html#/skills/1');
  await box(page, 'Instructions').fill('Write shorter.'); await button(page, 'Save').click();
  await expect(page.getByText('tone saved, but not active yet')).toBeVisible();
});

test('skills: list, create, delete', async ({page}, info) => {
  const s = await fake(page); await page.goto('index.html#/skills');
  await expect(page.getByRole('link', {name: 'tone'})).toBeVisible(); await noOverflow(page); await shot(page, 'skills', info.project.name);
  await button(page, 'New skill').click(); await button(page, 'Save').click(); await expect(page.getByText('Give the skill a name.')).toBeVisible();
  await box(page, 'Name').fill('facts'); await box(page, 'Description').fill('For research.'); await box(page, 'Instructions').fill('Use sources.'); await button(page, 'Save').click();
  await expect.poll(() => s.sent('POST', '/skills')[0]?.body).toEqual({name: 'facts', description: 'For research.', content: 'Use sources.'});
  await button(page, 'Back to skills').click(); await button(page, 'Delete tone').click();
  await expect(question(page)).toContainText('invoice-agent');
});

test('the places are reached on every size, in dark too', async ({page}, info) => {
  await fake(page); await page.goto('index.html');
  await openSide(page); await page.locator('cq-sidebar').getByText('Workflows').click();
  await expect(heading(page, 'Workflows')).toBeVisible();
  await openSide(page); await account(page).click(); await page.locator('cq-menu').getByRole('radio', {name: 'Dark'}).click();
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'dark'); await page.keyboard.press('Escape'); await shot(page, 'dark', info.project.name);
});

test('the look and the mode are chosen in the user menu, which stays open', async ({page}, info) => {
  await page.emulateMedia({colorScheme: 'dark'}); await fake(page); await page.goto('index.html'); await openSide(page); await account(page).click();
  const menu = page.locator('cq-menu').filter({has: page.locator('cq-theme-toggle')}), root = page.locator('html'), pick = (name: string) => menu.getByRole('radio', {name}).click();
  await pick('Light'); await expect(root).toHaveAttribute('data-mode', 'light'); await pick('SAP Fiori'); await expect(root).toHaveAttribute('data-look', 'fiori'); await expect(root).toHaveAttribute('data-mode', 'light');
  await pick('Dark'); await expect(root).toHaveAttribute('data-mode', 'dark'); await pick('Cinque'); await pick('Light'); await pick('System'); await expect(root).toHaveAttribute('data-mode', 'dark');
  await expect(menu.getByRole('radio', {name: 'System'})).toBeChecked(); await expect(menu.getByRole('radio', {name: 'Cinque'})).toBeChecked(); await shot(page, 'menu', info.project.name);
  await page.emulateMedia({colorScheme: 'light'}); await expect(root).toHaveAttribute('data-mode', 'light'); await page.reload();
  await expect(root).toHaveAttribute('data-look', 'cinque'); expect(await page.evaluate(() => localStorage.getItem('workspace-mode'))).toBe('system');
});

test('a save keeps the order of the skills', async ({page}) => {
  const s = await fake(page); s.d.agents[0].skills = ['tone', 'review'];
  await page.goto('index.html#/agents/1'); await box(page, 'Description').fill('Checks every invoice.'); await button(page, 'Save').click();
  await expect(page.getByText('invoice-agent saved and active.').first()).toBeVisible();
  expect(s.d.agents[0].skills).toEqual(['tone', 'review']);
});

test('a list that is opened again shows no old rows, so nothing moves under the pointer', async ({page}) => {
  const s = await fake(page); await page.goto('index.html#/skills'); await page.getByRole('link', {name: 'tone'}).click();
  await expect(box(page, 'Name')).toHaveValue('tone');
  s.d.skills.unshift({id: 9, name: 'aaa', description: 'New.', content: 'x'});
  let release = () => {}; const held = new Promise<void>(done => { release = done; });
  await page.route('**/admin/api/skills', async route => { await held; await route.fallback(); });
  await button(page, 'Back to skills').click();
  await expect(page.locator('cq-skeleton:visible')).toHaveCount(1); await expect(button(page, 'Delete tone')).toHaveCount(0);
  release(); await button(page, 'Delete tone').click(); await expect(question(page)).toContainText('invoice-agent');
});

test('the browser\'s Back closes a dialog with its page', async ({page}) => {
  await fake(page); await page.goto('index.html'); await page.getByRole('link', {name: 'invoice-agent'}).click();
  await page.getByRole('tab', {name: /^Tools/}).click(); await button(page, 'Add tool').click();
  await expect(page.locator('cq-dialog[open]')).toBeVisible(); await page.goBack();
  await expect(page.locator('cq-dialog[open]')).toHaveCount(0);
  await button(page, 'Actions for reviewer').click(); await expect(page.getByRole('menuitem', {name: 'Delete'})).toBeVisible();
});

test('an unknown address opens the list of agents', async ({page}) => {
  await fake(page); await page.goto('index.html#/agents'); await expect(page.getByRole('link', {name: 'invoice-agent'})).toBeVisible();
  await page.goto('index.html#/settings'); await expect(page.getByRole('dialog', {name: 'Settings'})).toBeVisible(); await expect(page.getByRole('link', {name: 'invoice-agent'})).toBeAttached();
  await page.goto('index.html#/nowhere/at/all'); await expect(page.getByRole('link', {name: 'invoice-agent'})).toBeVisible();
});

test('account and finished runs stand at the foot of the sidebar, on every size', async ({page}, info) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.text().includes('beforetoggle')) errors.push(m.text()); });
  const name = 'ann.example-with-a-long-name@subsidiary.example.com';
  await fake(page, d => { d.label = name; }); await page.goto('index.html'); await openSide(page);
  const user = account(page), bell = page.getByRole('button', {name: /^Finished runs/});
  await expect(user).toHaveAccessibleName(name); // Named once: the picture adds nothing.
  await expect.poll(async () => (await page.locator('cq-sidebar').boundingBox())!.x).toBeGreaterThanOrEqual(0); // It slides in.
  const side = (await page.locator('cq-sidebar').boundingBox())!, u = (await user.boundingBox())!, b = (await bell.boundingBox())!;
  expect(u.x + u.width).toBeLessThanOrEqual(b.x); // The name is cut, it does not run under the bell.
  expect(b.x + b.width).toBeLessThanOrEqual(side.x + side.width); expect(u.y).toBeGreaterThan(page.viewportSize()!.height - 70);
  await user.click(); await expect(page.locator('cq-menu').getByRole('radio', {name: 'Dark'})).toBeInViewport({ratio: 1}); await shot(page, 'foot', info.project.name);
  await page.keyboard.press('Escape'); await expect(user).toBeFocused();
  await bell.click(); const list = page.locator('.csBellList'); await expect(list).toBeInViewport({ratio: 1}); await expect(list).toContainText(/ago|now|yesterday/);
  await page.keyboard.press('Escape'); await expect(bell).toBeFocused();
  expect(errors).toEqual([]);
});

test('the sidebar folds with the button beside the name, and stays folded', async ({page}, info) => {
  test.skip(small(page)); await fake(page); await page.goto('index.html');
  const side = page.locator('cq-sidebar'), width = async () => (await side.boundingBox())!.width, fold = side.getByRole('button', {name: /sidebar/i});
  await expect(side.getByText('Agent console')).toBeVisible(); await fold.click(); await expect.poll(width).toBeLessThan(60);
  await shot(page, 'folded', info.project.name);
  await account(page).click(); await expect(page.locator('cq-menu').getByRole('radio', {name: 'Dark'})).toBeInViewport({ratio: 1}); await page.keyboard.press('Escape'); await expect(account(page)).toBeFocused();
  await expect(page.getByRole('button', {name: /^Finished runs/})).toBeInViewport({ratio: 1});
  await page.reload(); await expect(account(page)).toBeVisible(); await expect.poll(width).toBeLessThan(60);
  await fold.click(); await expect.poll(width).toBeGreaterThan(200); await expect(side.getByText('Agent console')).toBeVisible();
});

test('in a narrow window the sidebar lies behind the menu button, and comes back', async ({page}) => {
  test.skip(small(page)); await fake(page); await page.goto('index.html'); await expect(account(page)).toBeVisible();
  await page.setViewportSize({width: 600, height: 800}); await expect(account(page)).not.toBeInViewport();
  await openSide(page); await expect(account(page)).toBeInViewport(); await page.locator('cq-sidebar').getByText('Skills').click();
  await expect(heading(page, 'Skills')).toBeVisible(); await expect(account(page)).not.toBeInViewport();
  await page.setViewportSize({width: 1440, height: 900}); await expect(account(page)).toBeInViewport();
});

for (const look of ['Evergreen', 'SAP Fiori', 'Cinque']) test(`the theme ${look} is chosen, kept, and leaves the pages whole`, async ({page}, info) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await fake(page); await page.goto('index.html'); await openSide(page);
  await account(page).click(); await page.locator('cq-menu').getByRole('radio', {name: look}).click(); await page.keyboard.press('Escape');
  const key = {Evergreen: 'evergreen', 'SAP Fiori': 'fiori', Cinque: 'cinque'}[look]!, root = page.locator('html');
  await expect(root).toHaveAttribute('data-look', key); await page.reload(); await expect(root).toHaveAttribute('data-look', key);
  await expect(page.getByRole('link', {name: 'invoice-agent'})).toBeVisible(); await noOverflow(page);
  // With a pointer an entry is 36px high as in the library, and 40px in Fiori as in SAP; a finger gets 44 in each.
  await openSide(page); const high = (await page.locator('cq-sidebar-item[value="runs"]').getByRole('button').boundingBox())!.height;
  const touch = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
  expect(high).toBe(touch ? 44 : key === 'fiori' ? 40 : 36);
  await expect(page.locator('cq-sidebar-item[data-here]')).toHaveAttribute('value', 'agents');
  // Fiori has the icons of SAP, also those a component draws itself; the other two have Tabler's.
  const entry = page.locator('cq-sidebar-item[value="agents"] cq-icon').first(), drawn = page.locator('cq-select cq-icon').first();
  for (const icon of [entry, drawn]) { await expect(icon.locator('.glyph')).toHaveCount(key === 'fiori' ? 1 : 0); await expect(icon.locator('svg')).toHaveCount(key === 'fiori' ? 0 : 1); }
  await shot(page, `look-${key}`, info.project.name);
  if (small(page)) await page.locator('cq-sidebar').getByText('Agents').click();
  await page.goto('index.html#/agents/1'); await expect(box(page, 'Description')).toBeVisible(); await noOverflow(page); await shot(page, `look-${key}-agent`, info.project.name);
  expect(errors).toEqual([]);
});

test('every icon of SAP the theme names is one UI5 has, and leaving Fiori gives the own icons back', async ({page}) => {
  await fake(page); await page.addInitScript(() => localStorage.setItem('agent-look', 'fiori')); await page.goto('index.html');
  await expect(page.getByRole('link', {name: 'invoice-agent'})).toBeVisible();
  const unknown = await page.evaluate(() => {
    const require = (window as unknown as {sap: {ui: {require: (name: string) => any}}}).sap.ui.require;
    const {sapIcons} = require('agent/console/theme/sap-icons') as {sapIcons: Record<string, string>}, pool = require('sap/ui/core/IconPool');
    return Object.values(sapIcons).filter(uri => !pool.getIconInfo(uri));
  });
  expect(unknown).toEqual([]);
  // No icon on the page is left with another drawing.
  await expect(page.locator('cq-icon svg')).toHaveCount(0);
  await openSide(page); await account(page).click(); await page.locator('cq-menu').getByRole('radio', {name: 'Evergreen'}).click(); await page.keyboard.press('Escape');
  await expect(page.locator('cq-icon .glyph')).toHaveCount(0);
});
