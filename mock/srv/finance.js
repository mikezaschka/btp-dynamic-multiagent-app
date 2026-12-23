const cds = require('@sap/cds')
module.exports = cds.service.impl(function () {
  this.on('remainingBudget', async req => {
    const center = await SELECT.one.from('mock.CostCenters').where({ID: req.data.costCenter})
    if (!center) return req.reject(404, `Cost centre ${req.data.costCenter} does not exist`)
    const {spent} = await SELECT.one.from('mock.Postings').columns('sum(amount) as spent').where({costCenter_ID: center.ID, month: {like: `${new Date().getUTCFullYear()}%`}})
    return Math.round((center.budget - (spent || 0)) * 100) / 100
  })
})
