/* Two analytical queries over the mock's own data, in the InA form the application was written against
 * (tests/fixtures/ina, recorded from a real system). It understands what agents/ina/protocol.py sends. */
const express = require('express')
const cds = require('@sap/cds')
const app = module.exports = express.Router()
app.use(express.json({limit: '2mb', type: () => true}))

const QUERIES = {
  '2CPLANACTUAL': {
    text: 'Plan against actual costs',
    dimensions: {COSTCENTER: 'Cost centre', REGION: 'Region', ACCOUNT: 'Account', YEAR: 'Year', MONTH: 'Month'},
    measures: {ACTUAL: 'Actual costs', PLAN: 'Planned costs', VARIANCE: 'Variance (actual minus plan)'},
    variables: [{name: 'P_YEAR', text: 'Fiscal year', dimension: 'YEAR', mandatory: true}, {name: 'P_REGION', text: 'Region', dimension: 'REGION', mandatory: false}],
    async rows() {
      const centers = new Map((await SELECT.from('mock.CostCenters')).map(c => [c.ID, c]))
      return (await SELECT.from('mock.Postings')).map(p => ({
        COSTCENTER: [p.costCenter_ID, centers.get(p.costCenter_ID).name], REGION: [centers.get(p.costCenter_ID).region], ACCOUNT: [p.account, p.accountName], YEAR: [p.month.slice(0, 4)], MONTH: [p.month],
        values: {ACTUAL: +p.amount, PLAN: +p.planned, VARIANCE: p.amount - p.planned}
      }))
    }
  },
  '2CSPEND': {
    text: 'Purchase spend',
    dimensions: {SUPPLIER: 'Supplier', COUNTRY: 'Country', COSTCENTER: 'Cost centre', MONTH: 'Month', STATUS: 'Status of the order'},
    measures: {ORDERED: 'Ordered', INVOICED: 'Invoiced', PAID: 'Paid'},
    variables: [],
    async rows() {
      const by = async name => new Map((await SELECT.from(`mock.${name}`)).map(r => [r.ID, r]))
      const suppliers = await by('Suppliers'), centers = await by('CostCenters'), orders = await by('PurchaseOrders'), facts = []
      const fact = (supplier, order, day, values) => { const s = suppliers.get(supplier), c = order && centers.get(order.costCenter_ID); facts.push({SUPPLIER: [s.ID, s.name], COUNTRY: [s.country], COSTCENTER: c ? [c.ID, c.name] : null, STATUS: order ? [order.status] : null, MONTH: [day.slice(0, 4) + day.slice(5, 7)], values}) }
      for (const o of orders.values()) fact(o.supplier_ID, o, o.orderedOn, {ORDERED: +o.amount, INVOICED: 0, PAID: 0})
      // An invoice without an order has no cost centre: the "not assigned" member of SAP.
      for (const v of await SELECT.from('mock.Invoices')) fact(v.supplier_ID, orders.get(v.order_ID), v.receivedOn, {ORDERED: 0, INVOICED: +v.amount, PAID: v.status === 'PAID' ? +v.amount : 0})
      return facts
    }
  }
}
const STRUCTURE = 'MEASURES_STRUCTURE'
const message = (Text, Type = 2) => ({Messages: [{Type, Number: 0, MessageClass: '', Text}]})
const list = Values => ({Encoding: 'None', Size: Values.length, Values})

function describe(query, source) {
  return {Cube: {
    DataSource: {...source, Description: query.text},
    Dimensions: [
      ...Object.entries(query.dimensions).map(([Name, Description]) => ({Name, Description, DimensionType: 3, KeyAttribute: `${Name}.KEY`, KeyAttributes: [`${Name}.KEY`], DataType: 'CHAR'})),
      {Name: STRUCTURE, Description: 'Key figures', DimensionType: 2, KeyAttribute: `${STRUCTURE}.KEY`, Members: Object.entries(query.measures).map(([key, text]) => ({[`${STRUCTURE}.KEY`]: key, [`${STRUCTURE}.LONG_TEXT`]: text, Unit: 'EUR'}))}
    ],
    Variables: query.variables.map(v => ({Name: v.name, Description: v.text, InputType: v.mandatory ? 'Mandatory' : 'Optional', VariableType: 'DimensionMemberVariable', FilterCapability: {ComparisonGroup: 'SingleValue'}, MultipleValues: false, DimensionReference: {Name: v.dimension}}))
  }, Messages: []}
}

/** Whether a member key passes the elements of one selection. */
const passes = (key, elements) => elements.some(({Comparison, Low, High}) => ({'=': key === Low, '<>': key !== Low, '>=': key >= Low, '<=': key <= Low, BETWEEN: key >= Low && key <= High})[String(Comparison).toUpperCase()])

/* The values of a VariableSubmit belong to its query instance, as in SAP. */
const instances = new Map()

function run(query, facts, definition, chosen) {
  const row = definition.Dimensions.filter(d => d.Axis === 'Rows'), column = definition.Dimensions.find(d => d.Axis === 'Columns')
  const measures = column.Members.map(m => m.Name)
  const selections = [...(definition.Filter?.Selection.Operator.SubSelections || []), ...chosen].map(s => s.SetOperand)
  const keyOf = (fact, name) => fact[name] ? fact[name][0] : ''
  const kept = facts.filter(f => selections.every(s => passes(keyOf(f, s.FieldName.replace(/\.KEY$/, '')), s.Elements)))
  const groups = new Map()
  for (const f of kept) {
    const id = JSON.stringify(row.map(d => keyOf(f, d.Name)))
    if (!groups.has(id)) groups.set(id, {members: row.map(d => f[d.Name]), sums: measures.map(() => 0)})
    measures.forEach((m, i) => { groups.get(id).sums[i] += f.values[m] })
  }
  const all = [...groups.values()], sorts = definition.Sort?.length ? definition.Sort : row.map(d => ({Dimension: d.Name, Direction: 'Asc'}))
  all.sort((a, b) => {
    for (const s of sorts) {
      const at = g => s.SortType === 'Measure' ? g.sums[measures.indexOf(s.MeasureName)] : (g.members[row.findIndex(d => d.Name === s.Dimension)] || [''])[0]
      const [x, y] = [at(a), at(b)]; if (x !== y) return (x < y ? -1 : 1) * (s.Direction === 'Desc' ? -1 : 1)
    }
    return 0
  })
  const shown = all.slice(0, definition.ResultSetFeatureRequest.SubSetDescription.RowTo)
  const dimensions = row.map((d, i) => {
    const members = []
    const indexes = shown.map(g => { const key = g.members[i] ? g.members[i][0] : ''; let at = members.findIndex(m => m[0] === key); if (at < 0) at = members.push([key, g.members[i] ? g.members[i][1] || key : 'Not assigned']) - 1; return at })
    const asked = (d.Attributes || []).map(a => a.Name), text = asked.find(a => !a.endsWith('.KEY'))
    const attributes = [{Name: `${d.Name}.KEY`, IsKey: true, PresentationType: 'Key', Obtainability: 'Always', ValueType: 'String', Values: members.map(m => m[0]), ValuesException: members.map(m => m[0] === '' ? 1 : 0)}]
    if (text) attributes.push({Name: text, IsKey: false, PresentationType: 'LongText', Obtainability: 'Always', ValueType: 'String', Values: members.map(m => m[1])})
    return {indexes, table: {Name: d.Name, DimensionType: 3, Attributes: attributes, MemberTypes: list(members.map(() => 0))}}
  })
  const cells = shown.flatMap(g => g.sums.map(v => Math.round(v * 100) / 100))
  return {Grids: [{
    Axes: [
      {Name: 'ROWS', Type: 'Rows', Dimensions: dimensions.map(d => d.table), TupleCount: shown.length, TupleCountTotal: all.length, Tuples: dimensions.map(d => ({MemberIndexes: list(d.indexes)}))},
      {Name: 'COLUMNS', Type: 'Columns', Dimensions: [{Name: STRUCTURE, DimensionType: 2, Attributes: [], MemberTypes: list(measures.map(() => 0))}], TupleCount: measures.length, TupleCountTotal: measures.length, Tuples: [{MemberIndexes: list(measures.map((_, i) => i))}]}
    ],
    Cells: {Values: list(cells), Units: list(cells.map(() => 'EUR')), Exceptions: list(cells.map(() => 0))},
    CellArraySizes: [shown.length, measures.length]
  }], Messages: []}
}

app.get('/GetServerInfo', (_, res) => res.json({
  ServerInfo: {ServerType: 'BW', Client: '100', SystemId: 'MCK', Version: '7.5'},
  Services: [{Service: 'Analytics', Capabilities: ['AttributeHierarchy', 'MetadataDimensionCanBeAggregated', 'SubsetDescription', 'Variables', 'StatefulDataProvider'].map(Capability => ({Capability, MinVersion: '1', MaxVersion: '1'}))}]
}))
app.post('/GetResponse', async (req, res, next) => { try {
  const {Metadata, Analytics} = req.body
  if (Analytics?.Actions) { for (const a of Analytics.Actions) for (const d of a.DataSources || []) instances.delete(d.InstanceId || d); return res.json(message('The query has been closed', 0)) }
  const source = (Metadata || Analytics)?.DataSource || {}, query = QUERIES[source.ObjectName]
  if (!query) return res.json(message(`Query ${source.ObjectName} is unknown`))
  if (Metadata) return res.json(describe(query, source))
  const definition = Analytics.Definition
  if (Analytics.ProcessingDirectives?.ProcessingStep === 'VariableSubmit') {
    if (instances.size > 500) instances.clear()
    instances.set(source.InstanceId, (definition.Variables || []).map(v => ({name: v.Name, selection: v.Values.Selection})))
    return res.json({Cube: {Name: source.ObjectName, Dimensions: Object.keys(query.dimensions).map(Name => ({Name, DimensionType: 3, KeyAttribute: `${Name}.KEY`, TextAttribute: `${Name}.LONG_TEXT`})), ServerState: {State: 0}}, Messages: []})
  }
  const submitted = instances.get(source.InstanceId) || []
  if (query.variables.some(v => v.mandatory && !submitted.some(s => s.name === v.name))) return res.json(message('The query can only run once all mandatory variables have values'))
  res.json(run(query, await query.rows(), definition, submitted.map(s => s.selection)))
} catch (e) { next(e) } })
