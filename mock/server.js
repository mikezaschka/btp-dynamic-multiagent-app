const cds = require('@sap/cds')
const express = require('express')
const {build} = require('./lib/data')

const basic = 'Basic ' + Buffer.from('mock:mock').toString('base64')
const signedIn = (req, res, next) => req.headers.authorization === basic ? next() : res.status(401).json({error: 'The mock takes the user mock with the password mock'})

/* SAP refuses a change without a CSRF token and hands one out on request. CAP does neither. */
const TOKEN = 'mock-csrf-token'
function csrf(req, res, next) {
  const sent = String(req.headers['x-csrf-token'] || '')
  if (sent.toLowerCase() === 'fetch') { res.set('x-csrf-token', TOKEN); res.append('set-cookie', 'SAP_SESSIONID_MCK_100=mock; path=/; HttpOnly') }
  else if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && sent !== TOKEN && !/\$batch$/.test(req.path)) return res.status(403).set('x-csrf-token', 'Required').type('text').send('CSRF token validation failed')
  next()
}

/* The application writes a space in a filter as "+". SAP Gateway reads that, CAP does not (OData V4). */
const spaces = (req, _, next) => { const at = req.url.indexOf('?'); if (at > 0) req.url = req.url.slice(0, at) + req.url.slice(at).replace(/\+/g, '%20'); next() }

/* Failures on request: PUT /control/faults {"status": 503, "times": 2, "path": "/odata"} */
let faults = []
function fail(req, res, next) {
  const fault = faults.find(f => f.times > 0 && req.path.startsWith(f.path))
  if (!fault) return next()
  fault.times -= 1
  setTimeout(() => fault.status ? res.status(fault.status).type('html').send('<html><body>The mock was told to fail</body></html>') : next(), fault.delay)
}

cds.on('bootstrap', app => {
  app.get('/control/faults', (_, res) => res.json(faults))
  app.put('/control/faults', express.json(), (req, res) => {
    const list = Array.isArray(req.body) ? req.body : req.body?.status || req.body?.delay ? [req.body] : []
    faults = list.map(f => ({status: Number(f.status) || 0, times: Number(f.times) || 1, path: String(f.path || '/'), delay: Math.min(Number(f.delay) || 0, 120000)})); res.json(faults)
  })
  app.use(fail)
  app.use('/odata', spaces, csrf)
  app.use('/sap/bw/ina', signedIn, csrf, require('./lib/ina'))
  app.use('/rest', signedIn, require('./lib/rest'))
  app.use('/mcp', signedIn, require('./lib/mcp'))
})
cds.on('served', async () => {
  const data = build()
  for (const [name, rows] of Object.entries(data)) await INSERT.into(`mock.${name}`).entries(rows)
})
module.exports = cds.server
