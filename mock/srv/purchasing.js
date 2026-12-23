const cds = require('@sap/cds')
module.exports = cds.service.impl(function () {
  const {Invoices} = this.entities
  const invoice = async (req, id) => await SELECT.one.from('mock.Invoices').where({ID: id}) || req.reject(404, `Invoice ${id} does not exist`)
  const change = async (id, data) => { await UPDATE('mock.Invoices').set(data).where({ID: id}); return SELECT.one.from(Invoices).where({ID: id}) }

  this.on('releaseInvoice', async req => {
    const row = await invoice(req, req.data.invoice)
    if (!['NEW', 'OPEN'].includes(row.status)) return req.reject(409, `Invoice ${row.ID} has the status ${row.status} and cannot be released`)
    const supplier = await SELECT.one.from('mock.Suppliers').where({ID: row.supplier_ID})
    if (supplier?.blocked) return req.reject(409, `Supplier ${supplier.ID} is blocked`)
    return change(row.ID, {status: 'RELEASED'})
  })
  this.on('blockInvoice', async req => {
    const row = await invoice(req, req.data.invoice)
    if (row.status === 'PAID') return req.reject(409, `Invoice ${row.ID} is already paid`)
    return change(row.ID, {status: 'BLOCKED', note: req.data.reason})
  })
  this.on('openAmount', async req => {
    const {sum} = await SELECT.one.from('mock.Invoices').columns('sum(amount) as sum').where({supplier_ID: req.data.supplier, status: {'!=': 'PAID'}})
    return Math.round((sum || 0) * 100) / 100
  })
})
