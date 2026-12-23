import {test, expect, type Page} from '@playwright/test';
import {box, button, dialog, fake, heading, noOverflow, preview, question, service, shot, small} from './fake';

const yes = (page: Page, name: string) => question(page).getByRole('button', {name, exact: true});
const tick = (page: Page, name: string | RegExp) => page.getByRole('checkbox', {name, exact: typeof name === 'string'});
const item = (page: Page, id: string, name: string) => page.locator(`[id$="--${id}"] cq-item`).filter({hasText: name});

test('services are listed, found and opened', async ({page}, info) => {
  await fake(page); await page.goto('index.html#/odata-services');
  await expect(page.getByText('Enabled (1)')).toBeVisible(); await expect(page.getByText('Disabled (1)')).toBeVisible(); await noOverflow(page); await shot(page, 'odata-list', info.project.name);
  await page.getByRole('searchbox', {name: 'Search OData services'}).fill('ecc'); await expect(page.getByRole('link', {name: /^Cost centres/})).toHaveCount(0);
  await page.getByRole('link', {name: /^Old orders/}).click(); await expect(heading(page, 'Old orders')).toBeVisible(); await expect(page).toHaveURL(/odata-services\/old-orders$/);
  if (small(page)) { await button(page, 'Back to OData services').click(); await expect(page.getByRole('link', {name: /^Old orders/})).toBeFocused(); }
});

test('a service shows what agents get from it, and a test call tells how it went', async ({page}, info) => {
  await fake(page); await page.goto('index.html#/odata-services/cost-centers');
  await expect(page.getByText('Centers, 2 of 4 fields readable')).toBeVisible(); await expect(page.getByText('Changes data').first()).toBeVisible();
  await expect(page.getByRole('link', {name: 'invoice-agent'})).toBeVisible(); await expect(box(page, 'Name')).not.toBeEditable();
  await button(page, 'Test').click(); await expect(page.getByText('Test call: 200 from S4 in 120 ms. Read 1 row of Centers as the technical user.')).toBeVisible();
  await noOverflow(page); await shot(page, 'odata-open', info.project.name);
  await box(page, 'Use it for').fill('Something else.'); await expect(button(page, 'Test')).toBeDisabled(); await expect(page.getByText('Test call: 200')).toHaveCount(0);
});

test('a field agents may write is named before the save, and the save carries the version', async ({page}, info) => {
  const s = await fake(page), stamp = s.d.odata[0].updated_at; await page.goto('index.html#/odata-services/cost-centers');
  await item(page, 'sets', 'Centres').click(); await expect(box(page, 'Technical name')).toHaveValue('Centers'); await shot(page, 'odata-set', info.project.name);
  // Create needs a field that can be written.
  await tick(page, 'Create').click(); await expect(page.getByText('Tick at least one writable field')).toBeVisible(); await expect(tick(page, 'Create')).not.toBeChecked();
  await tick(page, 'Write').nth(3).click(); await tick(page, 'Create').click(); await expect(tick(page, 'Create')).toBeChecked();
  await button(page, 'Apply').click(); await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByText(/Not saved yet: Create on "Centres"/)).toBeVisible(); expect(s.sent('PUT', '/odata/services/cost-centers')).toHaveLength(0); await shot(page, 'odata-pending', info.project.name);
  await button(page, 'Save').click(); await expect(question(page)).toContainText('The agent invoice-agent has "Allow writes"'); await expect(question(page)).toContainText('the field Note writable'); await shot(page, 'odata-question', info.project.name);
  await yes(page, 'Cancel').click(); await expect(button(page, 'Save')).toHaveCount(1); expect(s.sent('PUT', '/odata/services/cost-centers')).toHaveLength(0);
  await button(page, 'Save').click(); await yes(page, 'Save').click(); await expect.poll(() => s.sent('PUT', '/odata/services/cost-centers').length).toBe(1);
  const body = s.sent('PUT', '/odata/services/cost-centers')[0].body, before = service().definition.entity_sets[0];
  expect(body.expected_updated_at).toBe(stamp); expect(body.kind).toBe('odata'); expect(body.definition.entity_sets[0].operations).toEqual(['list', 'get', 'create']);
  expect(body.definition.entity_sets[0].fields).toEqual(before.fields.map(f => f.name === 'Note' ? {...f, writable: true} : f)); expect(body).not.toHaveProperty('used_by');
  await expect(button(page, 'Save')).toHaveCount(0);
});

test('reading follows the rules: personal data is asked about, a filter needs reading', async ({page}, info) => {
  const s = await fake(page); await page.goto('index.html#/odata-services/cost-centers'); await item(page, 'sets', 'Centres').click();
  await tick(page, 'Filter').nth(3).click(); await expect(page.getByText('A field must be readable before it can be filtered.')).toBeVisible(); await expect(tick(page, 'Filter').nth(3)).not.toBeChecked();
  await tick(page, 'Read').nth(2).click(); await expect(question(page)).toContainText('"Manager" is marked as personal data'); await yes(page, 'Cancel').click(); await expect(tick(page, 'Read').nth(2)).not.toBeChecked();
  await tick(page, 'Read').nth(0).click(); await expect(tick(page, 'Filter').nth(0)).not.toBeChecked(); await expect(page.getByText(/cannot read the key field CostCenter/)).toBeVisible();
  // Everything at once leaves personal data out, and can be taken back.
  await button(page, 'Read these 2 fields').click(); await expect(page.getByRole('tab', {name: 'Fields (3 of 4)'})).toBeVisible(); await button(page, 'Undo').click(); await expect(page.getByRole('tab', {name: 'Fields (1 of 4)'})).toBeVisible();
  await button(page, 'Details of Budget').click(); await box(page, 'What its values mean').fill('no pair'); await expect(page.getByText('Write each as "value = meaning"')).toBeVisible(); await button(page, 'Apply').click(); await expect(page.getByText(/^Not applied\./)).toBeVisible(); await shot(page, 'odata-refused', info.project.name);
  await box(page, 'What its values mean').fill('0 = none'); await button(page, 'Apply').click(); await button(page, 'Save').click();
  await expect.poll(() => s.sent('PUT', '/odata/services/cost-centers')[0]?.body.definition.entity_sets[0].fields[1].values).toEqual([{value: '0', meaning: 'none'}]); // Nothing opened: no question.
});

test('a dialog that is closed with changes asks, and comes back', async ({page}) => {
  await fake(page); await page.goto('index.html#/odata-services/cost-centers'); await item(page, 'sets', 'Centres').click();
  await page.locator('[id$="--entityTitle"]').getByRole('textbox').fill('Other title'); await page.keyboard.press('Escape'); await expect(question(page)).toContainText('Discard the changes to this entity set?');
  await yes(page, 'Cancel').click(); await expect(page.locator('[id$="--entityTitle"]').getByRole('textbox')).toHaveValue('Other title');
  await dialog(page).getByRole('button', {name: 'Cancel', exact: true}).click(); await yes(page, 'Discard').click(); await expect(dialog(page)).toHaveCount(0); await expect(button(page, 'Save')).toHaveCount(0);
});

test('an operation: a POST always changes data, a GET only by agreement not', async ({page}, info) => {
  const s = await fake(page); await page.goto('index.html#/odata-services/cost-centers');
  await item(page, 'operations', 'Release budget').click(); await expect(tick(page, /^Changes data/)).toBeDisabled(); await expect(page.getByText('always counts as changing data')).toBeVisible(); await shot(page, 'odata-operation', info.project.name); await dialog(page).getByRole('button', {name: 'Cancel', exact: true}).click();
  await item(page, 'operations', 'Forecast').click(); await tick(page, /^Changes data/).click(); await expect(question(page)).toContainText('not changing data'); await yes(page, 'It only reads').click(); await expect(tick(page, /^Changes data/)).not.toBeChecked();
  await button(page, 'Apply').click(); await expect(page.getByText(/marked as only reading: the operation "Forecast"/)).toBeVisible();
  await button(page, 'Save').click(); await expect(question(page)).toContainText('Agents without "Allow writes" that use this service: reviewer'); await yes(page, 'Save').click();
  await expect.poll(() => s.sent('PUT', '/odata/services/cost-centers')[0]?.body.definition.operations[1].changes_data).toBe(false);
});

test('an import brings what is chosen, switched off', async ({page}, info) => {
  const s = await fake(page, d => { d.metadata.entity_sets.push({...preview().entity_sets[0], name: 'Centers', entity_type: 'COSTS.Center', label: 'Centers', keys: [{name: 'CostCenter', type: 'Edm.String'}], status: 'changed', fields: [['CostCenter', 'Edm.String'], ['Budget', 'Edm.Decimal'], ['Manager', 'Edm.String'], ['Region', 'Edm.String']].map(([name, type]) => ({name, type, label: name, declared: {filterable: true, creatable: false, updatable: false}})), fields_total: 4}); });
  await page.goto('index.html#/odata-services/cost-centers'); await button(page, 'Import from SAP').click(); await expect(page.getByText(/The metadata declares entity sets: 2/)).toBeVisible(); await expect(button(page, 'Import')).toBeDisabled();
  expect(s.sent('POST', '/odata/metadata')[0].body).toEqual({destination: 'S4', service_path: '/sap/opu/odata/sap/COSTS', odata_version: 'v2', user_context: false, service: 'cost-centers'});
  await tick(page, 'Items').click(); await tick(page, 'Region').click(); await tick(page, 'Close').click(); await expect(page.getByText('Add 3 items')).toBeVisible(); await shot(page, 'odata-import', info.project.name); await button(page, 'Import').click();
  await expect(page.getByText('Items, 0 of 3 fields readable, no description yet')).toBeVisible(); await expect(page.getByText(/Not saved yet/)).toHaveCount(0); // It opens nothing.
  await button(page, 'Save').click(); await expect.poll(() => s.sent('PUT', '/odata/services/cost-centers').length).toBe(1);
  const d = s.sent('PUT', '/odata/services/cost-centers')[0].body.definition; expect(d.entity_sets[1].operations).toEqual([]); expect(d.entity_sets[1].fields.every((f: any) => !f.selectable && !f.filterable && !f.writable)).toBe(true);
  expect(d.entity_sets[0].fields.map((f: any) => f.name)).toEqual(['CostCenter', 'Budget', 'Manager', 'Note', 'Region']); expect(d.operations.find((o: any) => o.name === 'Close')).toMatchObject({enabled: false, changes_data: true});
});

test('a new service: the destination is chosen or typed, and what is missing is said', async ({page}, info) => {
  const s = await fake(page); await page.goto('index.html#/odata-services'); await button(page, 'New service').click(); await expect(heading(page, 'New service')).toBeVisible();
  await button(page, 'Create').click(); await expect(page.getByText('Enter a business name.').first()).toBeVisible(); await expect(box(page, 'Name')).toBeFocused(); await shot(page, 'odata-new', info.project.name);
  await box(page, 'Name').fill('orders'); await box(page, 'Title').fill('Orders'); await box(page, 'Use it for').fill('Open purchase orders.'); await box(page, 'Service path').fill('/sap/opu/odata/sap/ORDERS');
  await button(page, 'Choose a destination').click(); await page.getByRole('option', {name: /S4_USER/}).click(); await expect(box(page, 'Destination')).toHaveValue('S4_USER');
  await expect(page.getByText(/This destination needs a signed-in user/)).toBeVisible(); await page.getByRole('radio', {name: 'Signed-in user'}).click(); await expect(page.getByText(/This destination needs a signed-in user/)).toHaveCount(0);
  await box(page, 'Destination').fill('MOCK'); await expect(page.getByText(/Not in the list of destinations/)).toBeVisible(); await noOverflow(page);
  await button(page, 'Create').click(); await expect(page).toHaveURL(/odata-services\/orders$/);
  expect(s.sent('POST', '/odata/services')[0].body).toMatchObject({name: 'orders', kind: 'odata', destination: 'MOCK', user_context: true, odata_version: 'v2', definition: {entity_sets: [], operations: []}});
});

test('a duplicate says what it opens; a delete says who uses it', async ({page}) => {
  const s = await fake(page, d => { d.odata[0].definition.entity_sets[0].fields[3].writable = true; d.odata[0].definition.entity_sets[0].operations.push('create'); }); await page.goto('index.html#/odata-services/cost-centers');
  await button(page, 'Actions for Cost centres').click(); await page.getByRole('menuitem', {name: 'Duplicate'}).click(); await expect(page.getByText(/^A copy of cost-centers/)).toBeVisible();
  await box(page, 'Name').fill('cost-centers-test'); await button(page, 'Create').click(); await expect(question(page)).toContainText('Create on "Centres"'); await yes(page, 'Create').click();
  await expect.poll(() => s.sent('POST', '/odata/services')[0]?.body.definition.entity_sets[0].name).toBe('Centers'); await expect(page).toHaveURL(/cost-centers-test$/);
  await page.goto('index.html#/odata-services/cost-centers'); await button(page, 'Actions for Cost centres').click(); await page.getByRole('menuitem', {name: 'Delete'}).click(); await expect(question(page)).toContainText('invoice-agent, reviewer'); await yes(page, 'Delete').click(); await expect(page.getByText('Still used by invoice-agent, reviewer')).toBeVisible();
});

test('a change somebody else saved is not overwritten', async ({page}) => {
  const s = await fake(page); await page.goto('index.html#/odata-services/cost-centers'); await box(page, 'Title').fill('Mine'); s.d.odata[0].title = 'Theirs'; s.d.odata[0].updated_at = new Date().toISOString();
  await button(page, 'Save').click(); await expect(page.getByText(/Somebody else saved it/)).toBeVisible(); expect(s.sent('PUT', '/odata/services/cost-centers')).toHaveLength(0); await expect(box(page, 'Title')).toHaveValue('Mine');
  await button(page, 'Reload').click(); await expect(box(page, 'Title')).toHaveValue('Theirs');
  // What the server refuses is said at its field.
  s.state.refuse = {path: '/odata/services/cost-centers', method: 'PUT', status: 422, detail: 'purpose: must be one line; definition.entity_sets.0: needs a key'}; await box(page, 'Title').fill('Mine'); await button(page, 'Save').click(); await expect(page.getByText('must be one line').first()).toBeVisible(); await expect(page.getByText(/Centres \(Centers\): needs a key/)).toBeVisible();
});

test('a query is described by SAP, tested and saved without its description', async ({page}, info) => {
  const s = await fake(page); await page.goto('index.html#/ina-queries'); await page.getByRole('link', {name: /^Spend/}).click(); await expect(page.getByText('Not described yet', {exact: true})).toBeVisible();
  await button(page, 'Read from SAP').click(); await expect(button(page, 'Measures (1)')).toBeVisible(); await button(page, 'Variables (1)').click(); await expect(page.getByText('P_YEAR, needs a value, single value')).toBeVisible();
  await button(page, 'Test').click(); await expect(page.getByText('Test read: HTTP 200 in 80 ms. Columns: ACTUAL.')).toBeVisible(); await noOverflow(page); await shot(page, 'ina-open', info.project.name);
  await box(page, 'Title').fill('Spend by month'); await button(page, 'Save').click(); await expect.poll(() => s.sent('PUT', '/ina/queries/spend').length).toBe(1); const body = s.sent('PUT', '/ina/queries/spend')[0].body; expect(body).not.toHaveProperty('definition'); expect(body.expected_updated_at).toBeTruthy(); expect(s.d.ina[1].definition).toBeTruthy();
});

test('another identity of a query in use is asked about', async ({page}, info) => {
  const s = await fake(page); await page.goto('index.html#/ina-queries/plan-actual'); await page.getByRole('radio', {name: 'Signed-in user'}).click(); await expect(page.getByText(/signs in with one fixed account/)).toBeVisible();
  await button(page, 'Save').click(); await expect(question(page)).toContainText('The agent invoice-agent uses this query.'); await shot(page, 'ina-question', info.project.name); await yes(page, 'Save').click(); await expect.poll(() => s.sent('PUT', '/ina/queries/plan-actual')[0]?.body.user_context).toBe(true); await expect(button(page, 'Save')).toHaveCount(0);
  await page.goto('index.html#/ina-queries/~new'); await box(page, 'Title').fill('Revenue'); await box(page, 'Name').fill('spend'); await box(page, 'Use it for').fill('Revenue by month.'); await box(page, 'Query in SAP').fill('2CREV'); await box(page, 'Destination').fill('S4');
  await button(page, 'Create').click(); await expect(page.getByText('The name spend is taken').first()).toBeVisible(); await box(page, 'Name').fill('revenue'); await button(page, 'Create').click(); await expect(page).toHaveURL(/ina-queries\/revenue$/);
});
