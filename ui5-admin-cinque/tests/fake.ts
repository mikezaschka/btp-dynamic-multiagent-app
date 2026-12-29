import {expect, type Page} from '@playwright/test';

export const ago = (minutes: number) => new Date(Date.now() - minutes * 60000).toISOString();
const SHOTS = process.env.SHOTS || '';
export async function shot(page: Page, name: string, project: string) { if (SHOTS) { await page.waitForTimeout(250); await page.screenshot({path: `${SHOTS}/${name}-${project}.png`, scale: 'css'}); } }
export const small = (page: Page) => page.viewportSize()!.width <= 832;
export const button = (page: Page, name: string | RegExp) => page.getByRole('button', {name, exact: typeof name === 'string'});
export const box = (page: Page, name: string) => page.getByRole('textbox', {name, exact: true});
export async function noOverflow(page: Page) {
  // A column that is closed is not looked at, and one that slides is waited for.
  await expect.poll(() => page.evaluate(() => { const p = document.querySelector('.csPages')!; return [document.documentElement, p, ...document.querySelectorAll('.csList, .csDesk')].filter(e => e.checkVisibility({visibilityProperty: true}) && e.scrollWidth > e.clientWidth).map(e => `${e.className} ${e.scrollWidth}/${e.clientWidth}`); })).toEqual([]);
}
/** Dialogs and headings are elements: their role is not in the light DOM. */
/** Goes to a section of the configuration of the agent, or to its overview. */
export async function part(page: Page, name: string) {
  const config = page.getByRole('tab', {name: 'Configuration'}), entry = page.locator('cq-anchor-nav').getByRole('button', {name, exact: true});
  if (name === 'Overview') return page.getByRole('tab', {name}).click();
  await expect(config.or(entry).first()).toBeVisible(); // A new agent has the sections only.
  if (await config.isVisible()) await config.click();
  await entry.click(); await expect(entry).toHaveAttribute('aria-current', 'true');
}
/** Goes back to the list of agents, which stands beside the agent where there is room. */
export async function toList(page: Page) { const back = button(page, 'Back to agents'); if (await back.isVisible()) await back.click(); }
export const dialog = (page: Page) => page.locator('cq-dialog[open]');
export const question = (page: Page) => page.locator('cq-alert-dialog[open]');
export const heading = (page: Page, text: string) => page.locator('cq-heading').filter({hasText: new RegExp(`^${text}$`), visible: true});
/** Chooses in a cq-select or cq-multi-select by its label. */
export async function choose(page: Page, label: string, option: string | RegExp) {
  await page.getByRole('combobox', {name: label, exact: true}).click();
  await page.getByRole('option', {name: option}).filter({visible: true}).first().click();
}

export const agent = (over: any = {}) => ({id: 1, name: 'invoice-agent', description: 'Checks invoices.', instructions: 'Read the invoice.', mcp_servers: [{url: 'https://tools.hana.ondemand.com/mcp', auth_mode: 'jwt'}], skills: ['tone'], peers: [], enabled: true, expose_chat: true, tier: 'basic', offered_as: [], channel_safe: false, expose_api: true, api_slug: 'invoice-agent', run_as_principal: 'ann@example.com', run_prompt: 'Check the new ones.', run_timeout_seconds: 900, model_name: '', deep: {enabled: false, planning: true, scratchpad: true, subagents: true, max_subagents: 5, subagent_max_depth: 1, subagent_instructions: ''}, expose_invoke: false, expose_joule: false, result_schema: null, invoke_limits: null, mcp_url: '', auth_mode: 'jwt', created_at: ago(9999), updated_at: ago(99), ...over});
export const step = (over: any) => ({branch_key: null, position: 1, agent_name: 'invoice-agent', instructions: '', fan_out: false, step_timeout_seconds: 300, kind: 'agent', config: {}, ...over});
const usage = {input_tokens: 12000, output_tokens: 800, cache_read_tokens: 0, total_tokens: 12800, requests: 4};

export const field = (over: any = {}) => ({name: 'CostCenter', type: 'Edm.String', label: 'Cost centre', selectable: true, filterable: true, writable: false, hint: '', values: [], personal_data: false, ...over});
export const service = (over: any = {}) => ({id: 1, name: 'cost-centers', title: 'Cost centres', purpose: 'Budget and spend of a cost centre.', not_for: 'Supplier invoices.', kind: 'odata', destination: 'S4', user_context: false, enabled: true, odata_version: 'v2', service_path: '/sap/opu/odata/sap/COSTS', metadata_fetched_at: ago(3000), created_at: ago(9999), updated_at: ago(500),
  used_by: [{agent_id: 1, agent: 'invoice-agent', enabled: true, expose_api: true, api_slug: 'invoice-agent', allow_write: true}, {agent_id: 2, agent: 'reviewer', enabled: false, expose_api: false, api_slug: '', allow_write: false}],
  definition: {entity_sets: [{name: 'Centers', title: 'Centres', path: '', entity_type: 'COSTS.Center', description: 'One row for each cost centre.', keys: [{name: 'CostCenter', type: 'Edm.String'}], operations: ['list', 'get'], fields: [field(), field({name: 'Budget', type: 'Edm.Decimal', label: 'Budget', filterable: false}), field({name: 'Manager', label: 'Manager', selectable: false, filterable: false, personal_data: true}), field({name: 'Note', label: 'Note', selectable: false, filterable: false})], navigations: [{name: 'to_Items', target: 'Items', collection: true, description: ''}], examples: [{description: 'Centres over budget', filter: 'Budget gt 1000', select: ['CostCenter'], orderby: '', top: 5}]}],
    operations: [{name: 'Release', qualified_name: '', title: 'Release budget', kind: 'function_import', http_method: 'POST', bound_to: null, parameters: [{name: 'CostCenter', type: 'Edm.String', required: true}], description: '', enabled: false, changes_data: true, returns: null}, {name: 'Forecast', qualified_name: '', title: 'Forecast', kind: 'function_import', http_method: 'GET', bound_to: null, parameters: [], description: '', enabled: true, changes_data: true, returns: null}]}, ...over});
export const query = (over: any = {}) => ({id: 1, name: 'plan-actual', title: 'Plan against actual', purpose: 'Compares plan and actual costs.', not_for: '', destination: 'S4', user_context: false, query: '2CPLANACTUAL', package: '', enabled: true, metadata_fetched_at: ago(3000), created_at: ago(9999), updated_at: ago(400), used_by: [{agent_id: 1, agent: 'invoice-agent', enabled: true, expose_api: false, api_slug: ''}],
  definition: {dimensions: [{name: 'COSTCENTER', label: 'Cost centre'}, {name: 'MONTH', label: 'Month'}], measures: [{name: 'ACTUAL', label: 'Actual costs', unit: 'EUR'}], variables: [{name: 'P_YEAR', label: 'Fiscal year', mandatory: true, type: 'single'}]}, ...over});
const offered = (name: string, fields: any[], over: any = {}) => ({name, path: name, entity_type: `COSTS.${name}`, label: name, keys: [{name: fields[0], type: 'Edm.String'}], keys_total: 1, fields: fields.map(f => ({name: f, type: 'Edm.String', label: f, declared: {filterable: true, creatable: false, updatable: false}})), fields_total: fields.length, navigations: [], navigations_total: 0, declared: {creatable: true, updatable: false, deletable: false}, status: 'new', new_fields: [], new_fields_total: 0, removed_fields: [], changed_keys: false, changed_types: [], truncated: false, ...over});
export const preview = () => ({fetched_at: ago(0), entity_sets: [offered('Items', ['ItemId', 'Amount', 'Text'], {label: 'Cost items'})], operations: [{name: 'Close', qualified_name: '', kind: 'function_import', http_method: 'POST', bound_to: null, parameters: [], parameters_total: 0, label: 'Close a period', status: 'new', suggested: {changes_data: true, known: true, returns: null}, truncated: false}], skipped: [], removed_entity_sets: [], removed_operations: [], removed_complete: true, skipped_stored_entity_sets: [], summary: {}, truncated: false, totals: {entity_sets: 1, operations: 1, skipped: 0}, warnings: []});

const node = (id: number, kind: string, name: string, over: any = {}) => ({id, kind, source_kind: 'odata', source_name: 'cost-centers', name, label: '', purpose: '', not_for: '', synonyms: [], examples: [], unit: null, readable: true, writable: false, is_key: false, type_name: null, parent_id: null, updated_at: ago(90), curated_at: null, ...over});

export function data() {
  return {
    label: 'Ann Example',
    agents: [agent(), agent({id: 2, name: 'reviewer', description: 'Reviews supplier bids.', tier: 'advanced', expose_api: false, api_slug: '', enabled: false, skills: [], mcp_servers: [{url: 'builtin:jira', auth_mode: 'destination', oauth: {destination: 'JIRA', project: 'ABC'}}, {url: 'https://sign.example.com/mcp', auth_mode: 'oauth2', oauth: {client_id: 'c1', token_url: 'https://sign.example.com/token', authorize_url: 'https://sign.example.com/auth', has_client_secret: true}}]})] as any[],
    skills: [{id: 1, name: 'tone', description: 'How we write.', content: 'Write short.'}, {id: 2, name: 'review', description: 'How we review.', content: 'Check each bid.'}] as any[],
    workflows: [{id: 5, name: 'RFP review', description: 'Reviews every bid.', api_slug: 'rfp', run_as_principal: '', run_timeout_seconds: 1800, skip_seen_items: true, max_parallel_items: 1, on_unknown_branch: 'fail', enabled: true, branches: [{key: 'legal', description: 'Needs a legal check.', position: 1}],
      steps: [step({instructions: 'Prepare the list.'}), step({position: 2, fan_out: true, instructions: 'List the bids.', config: {max_new_items: 3}}), step({position: 1, branch_key: 'legal', agent_name: 'reviewer', instructions: 'Check the terms.'}), step({position: 3, kind: 'approval', agent_name: '', config: {title: 'Approve the review', expires_after_hours: 24}})]}] as any[],
    runs: [{id: 'r1', agent_id: 1, agent_name: 'invoice-agent', trigger: 'scheduler', status: 'success', started_at: ago(62), finished_at: ago(60), summary: 'Two invoices checked.', error: null, notified: false, created_by: null, usage, cost: {amount: 0.0412, currency: 'EUR', complete: true}, report: {body_md: '## Result\n\nTwo invoices are **fine**. <img src=x onerror="window.hacked=1">'}, activity: {events: [{ts: ago(61), agent: 'invoice-agent', kind: 'tool', tool: 'read_invoice', detail: 'number 90001', status: 'ok', output: '1,200 EUR'}, {ts: ago(61), agent: 'invoice-agent', kind: 'tool', tool: 'post_note', status: 'error', output: 'No access'}], plan: [{content: 'Read the invoices', status: 'completed'}, {content: 'Report', status: 'in_progress'}], dropped: 0}},
      {id: 'r2', agent_id: 1, agent_name: 'invoice-agent', trigger: 'manual', status: 'failed', started_at: ago(200), finished_at: ago(199), summary: null, error: 'TimeoutError: no answer', notified: false, created_by: 'ann@example.com', usage: null, cost: null}] as any[],
    workflowRuns: [{run: {id: 'w1', workflow_id: 5, workflow_name: 'RFP review', trigger: 'manual', status: 'waiting', started_at: ago(30), finished_at: ago(25), items_total: 2, items_succeeded: 1, items_failed: 0, items_skipped: 0, summary: '2 item(s): 1 succeeded, 1 waiting for approval.', error: null, created_by: 'ann@example.com', usage, cost: {amount: 0, currency: 'EUR', complete: false}},
      items: [{id: 'i1', workflow_run_id: 'w1', item_key: 'a', title: 'Office chairs', branches: ['legal'], status: 'waiting', error: null, started_at: ago(29), finished_at: null}, {id: 'i2', workflow_run_id: 'w1', item_key: 'b', title: 'Desks', branches: [], status: 'success', error: null, started_at: ago(29), finished_at: ago(27)}],
      steps: [{id: 's1', workflow_run_id: 'w1', item_run_id: null, branch_key: null, position: 1, agent_name: 'invoice-agent', status: 'success', output: 'The list is ready.', error: null, started_at: ago(30), finished_at: ago(29), usage, cost: null}, {id: 's2', workflow_run_id: 'w1', item_run_id: 'i1', branch_key: 'legal', position: 1, agent_name: 'reviewer', status: 'success', output: 'The terms are fine.', error: null, started_at: ago(28), finished_at: ago(27), usage: null, cost: null},
        {id: 's5', workflow_run_id: 'w1', item_run_id: null, branch_key: null, position: 2, agent_name: 'invoice-agent', status: 'success', output: '[{"id": "a", "title": "Office chairs"}, {"id": "b", "title": "Desks"}]', error: null, started_at: ago(29), finished_at: ago(29), usage, cost: null},
        {id: 's3', workflow_run_id: 'w1', item_run_id: 'i1', branch_key: null, position: 3, agent_name: 'approval', status: 'waiting', output: null, error: null, started_at: ago(26), finished_at: null, usage: null, cost: null},
        {id: 's4', workflow_run_id: 'w1', item_run_id: 'i2', branch_key: null, position: 3, agent_name: 'approval', status: 'success', output: 'Fine for desks.', error: null, started_at: ago(28), finished_at: ago(27), usage: null, cost: null}],
      approvals: [{id: 'a1', workflow_run_id: 'w1', workflow_id: 5, item_run_id: 'i1', step_run_id: 's3', branch_key: null, position: 3, kind: 'approval', title: 'Approve the review', status: 'waiting', resume_status: null, decided_by: null, decided_at: null, created_at: ago(26), expires_at: ago(-600)}]}] as any[],
    model: {model_name: 'gpt-5', available: ['gpt-5', 'claude-sonnet'], default: 'gpt-5'}, orchestrator: 'Hand tasks to the right agent.',
    odata: [service(), service({id: 2, name: 'old-orders', title: 'Old orders', enabled: false, destination: 'ECC', definition: {entity_sets: [], operations: []}, used_by: []})] as any[],
    ina: [query(), query({id: 2, name: 'spend', title: 'Spend', query: '2CSPEND', definition: null, metadata_fetched_at: null, used_by: []})] as any[],
    destinations: {items: [{name: 'S4', description: 'Finance system', type: 'HTTP', proxy_type: 'Internet', authentication: 'BasicAuthentication', level: 'subaccount', user_propagating: false, usable: true, reason: null, notes: [], shadows_subaccount: false}, {name: 'S4_USER', description: '', type: 'HTTP', proxy_type: 'OnPremise', authentication: 'PrincipalPropagation', level: 'subaccount', user_propagating: true, usable: true, reason: null, notes: [], shadows_subaccount: false}], truncated: false, skipped: 0, warnings: []} as any,
    metadata: preview() as any,
    catalog: {sources: [{kind: 'odata', name: 'cost-centers', title: 'Cost centres', destination: 'S4', user_context: false, enabled: true, used_by: ['invoice-agent'], nodes: 4, last_import: ago(90), hint_completeness: 0.5}, {kind: 'ina', name: 'plan-actual', title: 'Plan against actual', destination: 'S4', user_context: false, enabled: true, used_by: ['invoice-agent'], nodes: 3, last_import: ago(90), hint_completeness: 0}],
      nodes: [node(1, 'source', 'cost-centers', {label: 'Cost centres', purpose: 'Budget and spend.'}), node(2, 'entity', 'Centers', {label: 'Centres'}), node(3, 'field', 'CostCenter', {parent_id: 2, is_key: true, type_name: 'Edm.String'}), node(4, 'field', 'Budget', {parent_id: 2, type_name: 'Edm.Decimal'}),
        node(11, 'source', 'plan-actual', {source_kind: 'ina', source_name: 'plan-actual', label: 'Plan against actual'}), node(12, 'query', '2CPLANACTUAL', {source_kind: 'ina', source_name: 'plan-actual', label: 'Plan query'}), node(13, 'measure', 'ACTUAL', {source_kind: 'ina', source_name: 'plan-actual', parent_id: 12, unit: 'EUR'})] as any[],
      edges: [{id: 1, from: 2, to: 12, kind: 'same_object', label: 'by name', curated: false}] as any[]},
    health: {checked: 1, healthy: 1, problems: [], destinations: []} as any,
    prices: {currency: 'EUR', capacity_unit_price: '1.10', prices: [{model: 'gpt-5', input_rate: '0.5', output_rate: '2', cache_read_rate: null}], unpriced_models: ['claude-sonnet'], updated_at: ago(1000)} as any,
    embeddings: {setting: {enabled: true, model: null}, effective_model: null, source: 'none', env_override: false, deployed: [], available: [], nodes: 12, vectors: 0, stale: 12, running: false, progress: null, last_run: null, resource_group: 'default', aicore_error: null} as any,
    notifications: [{kind: 'agent', run_id: 'r2', name: 'invoice-agent', status: 'failed', trigger: 'manual', created_by: null, finished_at: ago(199), unread: true}] as any[]
  };
}
export type Data = ReturnType<typeof data>;

/** Answers as agents/admin.py does for the calls the console makes. `refuse` answers one call with an error. */
export async function fake(page: Page, change: (d: Data) => void = () => {}) {
  const d = data(); change(d);
  const calls: {method: string; path: string; body: any}[] = [];
  const state: {refuse?: {path: string; method?: string; status: number; detail: any}; reload_failed?: boolean} = {};
  await page.route('**/admin/api/**', async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname.replace('/admin/api', ''), method = req.method(), body = req.postDataJSON();
    calls.push({method, path, body});
    const json = (value: any, status = 200) => route.fulfill({status, json: value}), live = {reloaded: !state.reload_failed, reload_failed: !!state.reload_failed};
    if (state.refuse && path === state.refuse.path && (!state.refuse.method || state.refuse.method === method)) return json({detail: state.refuse.detail}, state.refuse.status);
    const [, area, id, sub] = path.split('/'), find = (list: any[]) => list.find(x => String(x.id ?? x.name) === id);
    const crud = (list: any[], extra: object) => {
      if (method === 'GET' && !id) return json(list);
      if (method === 'POST' && !id) { const row = {id: 100 + list.length, ...body}; list.push(row); return json({...row, ...extra}, 201); }
      const row = find(list); if (!row) return json({detail: 'Not found'}, 404);
      if (method === 'PUT') { Object.assign(row, body); return json({...row, ...extra}); }
      if (method === 'DELETE') { list.splice(list.indexOf(row), 1); return route.fulfill({status: 204, headers: {'X-OData-Reloaded': 'true'}}); }
      return json(row);
    };
    if (path === '/whoami') return json({principal: 'ann@example.com', label: d.label});
    if (area === 'notifications') return method === 'POST' ? (d.notifications.forEach(n => { n.unread = false; }), json({seen_at: ago(0)})) : json({items: d.notifications, unread_count: d.notifications.filter(n => n.unread).length, seen_at: ago(500)});
    if (area === 'agents') {
      if (sub === 'run') return json({run_id: 'r1'}, 202);
      if (sub === 'where-used') return json({agent: {id: 1, name: 'invoice-agent'}, peers: [], workflows: [{id: 5, name: 'RFP review', api_slug: 'rfp', enabled: true, steps: [{position: 1, branch_key: null}, {position: 2, branch_key: null}]}]});
      if (sub === 'credentials') return json([{url: 'https://sign.example.com/mcp', auth_mode: 'oauth2', needs_token: true, has_token: false, login_url: '/oauth/login?x=1', token_state: 'none', expires_at: null, no_user_token: false}]);
      return crud(d.agents, live);
    }
    if (area === 'skills') return crud(d.skills, live);
    if (area === 'workflows') return sub === 'run' ? json({run_id: 'w1'}, 202) : crud(d.workflows, {});
    if (area === 'runs') return id ? (find(d.runs) ? json(find(d.runs)) : json({detail: 'Run not found'}, 404)) : json(d.runs);
    if (area === 'workflow-runs') return id ? json(d.workflowRuns.find(r => r.run.id === id)) : json(d.workflowRuns.map(r => r.run));
    if (area === 'workflow-approvals' && !id) return json(d.workflowRuns.flatMap(r => r.approvals).filter((a: any) => a.status === 'waiting').map((a: any) => ({...a, workflow_name: 'RFP review', item_title: 'Office chairs'})));
    if (area === 'workflow-approvals') {
      const a = d.workflowRuns[0].approvals.find((x: any) => x.id === id);
      if (method === 'POST') { Object.assign(a, {status: body.decision === 'reject' ? 'rejected' : 'approved', decided_by: 'ann@example.com', decided_by_name: 'Ann Example', decided_at: ago(0), note: body.note || null}); d.workflowRuns[0].run.status = 'success'; const at = d.workflowRuns[0].steps.find((x: any) => x.id === a.step_run_id); if (at) at.status = body.decision === 'reject' ? 'rejected' : 'success'; }
      return json({...a, text: '## From reviewer\nBid A is complete. <b>not bold</b>'});
    }
    if (area === 'model') { if (method === 'PUT') d.model.model_name = body.model_name; return json(d.model); }
    if (area === 'orchestrator') { if (method === 'PUT') d.orchestrator = body.instructions; return json({instructions: d.orchestrator, ...live}); }
    if (area === 'model-providers') return json({providers: ['anthropic', 'openai'].map(p => ({provider: p, stored: p === 'openai', enabled: p === 'openai', has_key: p === 'openai', key_source: p === 'openai' ? 'setting' : 'none', has_stored_key: p === 'openai', base_url: '', models: p === 'openai' ? ['gpt-5'] : [], effective_models: []})), aicore_configured: true, available_models: [], default_model: 'gpt-5', ...live});
    if (area === 'model-prices') { if (method === 'PUT') Object.assign(d.prices, {capacity_unit_price: body.capacity_unit_price, prices: body.prices, unpriced_models: [], updated_at: ago(0)}); return json(d.prices); }
    if (area === 'cost') return json({usage_service: 'off', currency: 'EUR', months: [{month: '2026-12', actual: null, actual_status: 'off', estimated: {amount: 3.2, currency: 'EUR', complete: true}, by_source: {chat: 2.1, workflow_step: 0.7, dashboard: 0.4, job: null}, by_model: []}]});
    if (path === '/data-catalog/embeddings') { if (method === 'PUT') d.embeddings.setting = body; return json(d.embeddings); }
    if (path === '/data-catalog/embeddings/deploy') { d.embeddings.deployed = [{model: body.model, status: 'PENDING', deployment_id: 'd1'}]; d.embeddings.available = []; return json({deployment_id: 'd1', status: 'PENDING', created: true}, 202); }
    if (path === '/credential-health') return json(d.health);
    if (path === '/data-catalog/sources') return json({sources: d.catalog.sources});
    if (path === '/data-catalog/rebuild') return json({imported: 1, removed: 0, vectors: 0});
    if (path === '/data-catalog/graph') { const q = (url.searchParams.get('q') || '').toLowerCase(), kinds = url.searchParams.get('kind')?.split(','); return json({nodes: d.catalog.nodes.filter(n => (!kinds || kinds.includes(n.kind)) && (!q || `${n.name} ${n.label}`.toLowerCase().includes(q))).map(n => ({...n, group: `${n.source_kind}:${n.source_name}`})), edges: d.catalog.edges, truncated: false}); }
    if (area === 'data-catalog' && id === 'sources') {
      const [, , , kind, name] = path.split('/'), mine = d.catalog.nodes.filter(n => n.source_kind === kind && n.source_name === name), of = (k: string) => mine.filter(n => n.kind === k), brief = (i: number) => d.catalog.nodes.find(n => n.id === i);
      return json({source: of('source')[0] || null, entities: of('entity').map(e => ({node: e, fields: mine.filter(n => n.parent_id === e.id)})), functions: of('function'), query: of('query')[0] ? {node: of('query')[0], dimensions: of('dimension'), measures: of('measure')} : null, edges: d.catalog.edges.map(e => ({...e, from_node: brief(e.from), to_node: brief(e.to)})), used_by: ['invoice-agent']});
    }
    if (area === 'data-catalog' && id === 'nodes') { const row = d.catalog.nodes.find(n => String(n.id) === sub); Object.assign(row, body, {curated_at: ago(0)}); return json(row); }
    if (path === '/data-catalog/edges') { const e = {id: 50, from: body.from_id, to: body.to_id, kind: body.kind, label: '', curated: true}; d.catalog.edges.push(e); return json(e, 201); }
    if (area === 'data-catalog' && id === 'edges') { d.catalog.edges = d.catalog.edges.filter(e => String(e.id) !== sub); return route.fulfill({status: 204}); }
    if (path === '/data-catalog/search') return json({candidates: [{source_kind: 'odata', source_name: 'cost-centers', kind: 'entity', name: 'Centers', label: 'Centres', purpose: 'Budget by cost centre', not_for: '', keys: [], relations: [], score: 1}], scope: 'all', mode: 'lexical'});
    if (path === '/odata/destinations') return json(d.destinations);
    if (path === '/odata/metadata') return json(d.metadata);
    if (area === 'odata' || area === 'ina') {
      // Rows by name, saved over the version that was read: as agents/odata/admin_routes.py and agents/ina/admin_routes.py.
      const [, , , name, call] = path.split('/'), list = area === 'odata' ? d.odata : d.ina, row = list.find(r => r.name === name);
      const summary = ({definition, ...r}: any) => ({...r, ...(area === 'odata' ? {counts: {entity_sets: definition.entity_sets.length, operations: definition.operations.length}, has_write: definition.entity_sets.some((e: any) => e.operations.includes('create'))} : {described: !!definition})});
      const full = (r: any) => ({...summary(r), definition: r.definition});
      if (!name && method === 'GET') return json(list.map(summary));
      if (!name) { if (list.some(r => r.name === body.name)) return json({detail: `The name ${body.name} is taken`}, 409); const made = {id: 50 + list.length, used_by: [], created_at: ago(0), updated_at: ago(0), definition: null, metadata_fetched_at: null, ...body}; list.push(made); return json(full(made), 201); }
      if (!row) return json({detail: 'No such entry'}, 404);
      if (call === 'test') return json(area === 'odata' ? {ok: true, code: null, status: 200, duration_ms: 120, service: name, enabled: true, read: 'list', target: 'Centers', rows: 1, identity: 'technical', destination: row.destination, message: '', warnings: []} : {ok: true, status: 200, duration_ms: 80, columns: ['ACTUAL']});
      if (call === 'describe') { Object.assign(row, {definition: query().definition, metadata_fetched_at: ago(0), updated_at: ago(0)}); return json({dimensions: 2, measures: 1, variables: 1, names: [], truncated: false, skipped: 0, metadata_fetched_at: ago(0), ...live}); }
      if (method === 'PUT') { const {expected_updated_at, ...rest} = body; if (expected_updated_at !== row.updated_at) return json({detail: 'It was changed meanwhile'}, 409); Object.assign(row, rest, {updated_at: ago(0)}); return json({...full(row), ...live}); }
      if (method === 'DELETE') { if (row.used_by.length) return json({detail: `Still used by ${row.used_by.map((u: any) => u.agent).join(', ')}`}, 409); list.splice(list.indexOf(row), 1); return route.fulfill({status: 204, headers: {'X-OData-Reloaded': 'true', 'X-Ina-Reloaded': 'true'}}); }
      return json(full(row));
    }
    if (area === 'reload') return json({status: 'ok', agents: d.agents.length, enabled: d.agents.filter(a => a.enabled).length});
    if (area === 'import') return json({status: 'ok', imported: body.agents.length, imported_skills: body.skills.length, warnings: [], ...live});
    if (area === 'export') return json({orchestrator_instructions: d.orchestrator, skills: d.skills, agents: d.agents, workflows: d.workflows});
    return json({detail: `The fake does not know ${method} ${path}`}, 501);
  });
  const sent = (method: string, path: string) => calls.filter(c => c.method === method && c.path === path);
  return {d, calls, state, sent};
}

/** The account at the foot of the sidebar. */
export const account = (page: Page) => page.locator('[id$="--userButton"]').getByRole('button');
/** Brings the sidebar into view where the window is narrow. */
export async function openSide(page: Page) {
  const open = page.locator('cq-app-header').getByRole('button').first();
  if (page.viewportSize()!.width <= 833) { await open.click(); await expect(account(page)).toBeInViewport(); }
}
