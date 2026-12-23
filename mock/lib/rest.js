/* Plain HTTP endpoints for the http step of a workflow. */
const express = require('express')
const cds = require('@sap/cds')
const app = module.exports = express.Router()
app.use(express.json({limit: '1mb', strict: false}), express.text({limit: '1mb', type: () => true}))

const RATES = {EUR: 1, USD: 1.08, GBP: 0.85, CHF: 0.95, PLN: 4.3, CZK: 25.1}
const outbox = [], tickets = []
let calls = 0

/** The invoices nobody has looked at yet, with what a check needs. */
app.get('/invoices/new', async (_, res) => {
  const rows = await SELECT.from('mock.Invoices').where({status: 'NEW'}).orderBy('ID')
  const items = []
  for (const v of rows) {
    const supplier = await SELECT.one.from('mock.Suppliers').where({ID: v.supplier_ID}), order = v.order_ID && await SELECT.one.from('mock.PurchaseOrders').where({ID: v.order_ID})
    items.push({invoice: v.ID, reference: v.reference, supplier: v.supplier_ID, supplierName: supplier.name, supplierBlocked: supplier.blocked, order: v.order_ID, orderedAmount: order ? order.amount : null, amount: v.amount, currency: v.currency, dueOn: v.dueOn, note: v.note})
  }
  res.json({count: items.length, invoices: items})
})
app.get('/exchange-rates', (req, res) => {
  const base = RATES[String(req.query.base || 'EUR').toUpperCase()]
  if (!base) return res.status(404).json({error: 'Unknown currency'})
  res.json({base: String(req.query.base || 'EUR').toUpperCase(), rates: Object.fromEntries(Object.entries(RATES).map(([k, v]) => [k, Math.round(v / base * 10000) / 10000]))})
})
/** A credit agency: the worse the rating, the higher the risk. */
app.get('/credit/:supplier', async (req, res) => {
  const row = await SELECT.one.from('mock.Suppliers').where({ID: req.params.supplier})
  if (!row) return res.status(404).json({error: 'Unknown supplier'})
  res.json({supplier: row.ID, score: 40 + row.rating * 11, risk: row.rating >= 4 ? 'low' : row.rating === 3 ? 'medium' : 'high'})
})
app.post('/messages', (req, res) => { const entry = {id: outbox.length + 1, at: new Date().toISOString(), message: req.body}; outbox.push(entry); res.status(201).json({id: entry.id, accepted: true}) })
app.get('/messages', (_, res) => res.json(outbox))
app.post('/tickets', (req, res) => { const entry = {ticket: `T-${1000 + tickets.length}`, at: new Date().toISOString(), content: req.body}; tickets.push(entry); res.status(201).json({ticket: entry.ticket}) })
app.get('/tickets', (_, res) => res.json(tickets))

app.get('/flaky', (_, res) => ++calls % 2 ? res.status(503).json({error: 'Not now. The next call works.'}) : res.json({ok: true}))
app.get('/slow', (req, res) => setTimeout(() => res.json({ok: true}), Math.min(Number(req.query.ms) || 3000, 120000)))
app.all('/status/:code', (req, res) => res.status(Math.min(Math.max(Number(req.params.code) || 500, 200), 599)).json({status: Number(req.params.code)}))
app.use((_, res) => res.status(404).json({error: 'The mock has no such path'}))
