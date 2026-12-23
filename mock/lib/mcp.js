/* A small MCP server (streamable HTTP, without sessions): tools that are not SAP data. */
const express = require('express')
const app = module.exports = express.Router()
app.use(express.json({limit: '1mb'}))

const POLICIES = [
  {id: 'P-1', title: 'Approval of invoices', text: 'Invoices up to 5,000 EUR may be released without an approval when they match their purchase order. Above that, or when the amount differs by more than 5 percent, a person approves.'},
  {id: 'P-2', title: 'Blocked suppliers', text: 'Nothing is paid to a blocked supplier. The invoice is blocked and purchasing is told.'},
  {id: 'P-3', title: 'Certificates', text: 'A supplier needs a valid certificate. 30 days before it ends the supplier is reminded, after it ended no new order is placed.'},
  {id: 'P-4', title: 'Travel', text: 'Trips are booked at least 14 days ahead. First class is not reimbursed.'}
]
const STOCK = {'MAT-100': 340, 'MAT-210': 6, 'MAT-320': 1200, 'MAT-415': 0, 'MAT-630': 85}
const notes = []

const string = description => ({type: 'string', description})
const TOOLS = [
  {name: 'search_policies', description: 'Search the company policies on purchasing, invoices and travel.', inputSchema: {type: 'object', properties: {query: string('Words to look for')}, required: ['query']},
    run: ({query}) => { const words = String(query).toLowerCase().split(/\W+/).filter(w => w.length > 3); const hits = POLICIES.filter(p => words.some(w => (p.title + ' ' + p.text).toLowerCase().includes(w.replace(/s$/, '')))); return {policies: hits.length ? hits : POLICIES} }},
  {name: 'get_stock', description: 'How many pieces of a material are in stock.', inputSchema: {type: 'object', properties: {material: string('Material number, for example MAT-100')}, required: ['material']},
    run: ({material}) => { if (!(material in STOCK)) throw Error(`Unknown material. Known: ${Object.keys(STOCK).join(', ')}`); return {material, pieces: STOCK[material]} }},
  {name: 'add_note', description: 'Write a note into the shared notebook.', inputSchema: {type: 'object', properties: {title: string('Title'), text: string('Text')}, required: ['title', 'text']},
    run: ({title, text}) => { notes.push({title, text}); return {saved: true, notes: notes.length} }},
  {name: 'list_notes', description: 'Read the notes of the shared notebook.', inputSchema: {type: 'object', properties: {}}, run: () => ({notes})}
]

function answer({method, params}) {
  if (method === 'initialize') return {protocolVersion: params?.protocolVersion || '2025-06-18', capabilities: {tools: {}}, serverInfo: {name: 'agent-mock', version: '1.0.0'}}
  if (method === 'ping') return {}
  if (method === 'tools/list') return {tools: TOOLS.map(({run, ...tool}) => tool)}
  if (method === 'tools/call') {
    const tool = TOOLS.find(t => t.name === params?.name)
    if (!tool) throw Object.assign(Error('Unknown tool'), {code: -32602})
    try { return {content: [{type: 'text', text: JSON.stringify(tool.run(params.arguments || {}))}]} } catch (e) { return {isError: true, content: [{type: 'text', text: e.message}]} }
  }
  throw Object.assign(Error('Method not found'), {code: -32601})
}
app.post('/', (req, res) => {
  const {id} = req.body || {}
  if (id === undefined) return res.status(202).end()
  try { res.json({jsonrpc: '2.0', id, result: answer(req.body)}) } catch (e) { res.json({jsonrpc: '2.0', id, error: {code: e.code || -32603, message: e.message}}) }
})
app.all('/', (_, res) => res.status(405).end())
