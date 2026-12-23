/* The made-up business data. The same on every start, with dates that follow today, so that
 * "last month" and "overdue" always have something to show. No name here belongs to a real company. */
const DAY = 86400000

function random(seed) {
  return () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 }
}
const iso = date => date.toISOString().slice(0, 10)
const money = value => Math.round(value * 100) / 100

const CENTERS = [
  ['4711', 'Marketing', 'NORTH', 'Kim Example', 480000], ['4712', 'Sales', 'NORTH', 'Lee Example', 720000],
  ['4713', 'IT', 'SOUTH', 'Sam Example', 960000], ['4714', 'Human Resources', 'SOUTH', 'Alex Example', 300000],
  ['4715', 'Production', 'WEST', 'Robin Example', 1800000], ['4716', 'Logistics', 'WEST', 'Toni Example', 840000]
]
const ACCOUNTS = [['400000', 'Material', 0.34], ['420000', 'Salaries', 0.38], ['470000', 'Travel', 0.08], ['480000', 'External services', 0.2]]
// name, country, rating, blocked, days the certificate is still valid
const SUPPLIERS = [
  ['Nordwind Papier', 'DE', 5, false, 420], ['Alpenblick Technik', 'AT', 4, false, 25], ['Blauer Anker Logistik', 'DE', 3, false, -40],
  ['Kiefer & Moos', 'DE', 4, false, 300], ['Sonnendeck Reisen', 'ES', 2, true, 120], ['Glaswerk Morgenrot', 'CZ', 5, false, 610],
  ['Silberbach Metall', 'CH', 4, false, 75], ['Tulpenfeld Software', 'NL', 3, false, 200], ['Rotkehl Catering', 'DE', 2, false, -5],
  ['Wolkenlos Reinigung', 'PL', 4, false, 150]
]
const GOODS = [['MAT-100', 'Printer paper, box', 28.5], ['MAT-210', 'Notebook 14 inch', 1140], ['MAT-320', 'Safety gloves', 9.9], ['MAT-415', 'Steel profile 2 m', 74.2], ['MAT-520', 'Consulting day', 1250], ['MAT-630', 'Pallet, wood', 18]]

function build(today = new Date()) {
  const next = random(20261), at = days => iso(new Date(today.getTime() + days * DAY))
  const pick = list => list[Math.floor(next() * list.length)]
  const months = Array.from({length: 18}, (_, i) => { const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 17 + i, 1)); return iso(d) })

  const CostCenters = CENTERS.map(([ID, name, region, manager, budget]) => ({ID, name, region, manager, budget, currency: 'EUR'}))
  const Postings = []
  for (const [center, name, , , budget] of CENTERS) for (const first of months) for (const [account, accountName, share] of ACCOUNTS) {
    const planned = money(budget / 12 * share)
    // IT spends more on external services than planned: something for a report to find.
    const drift = center === '4713' && account === '480000' ? 1.35 : 0.85 + next() * 0.28
    const postedOn = `${first.slice(0, 8)}${String(1 + Math.floor(next() * 27)).padStart(2, '0')}`
    if (postedOn > iso(today)) continue
    Postings.push({ID: String(100000001 + Postings.length), costCenter_ID: center, account, accountName, month: first.slice(0, 4) + first.slice(5, 7), postedOn, planned, amount: money(planned * drift), currency: 'EUR', text: `${accountName} ${name}`})
  }

  const Suppliers = SUPPLIERS.map(([name, country, rating, blocked, valid], i) => ({
    ID: String(1001 + i), name, country, rating, blocked, certificateUntil: at(valid), note: blocked ? 'Blocked after repeated wrong deliveries.' : '',
    email: `office@${name.toLowerCase().replace(/[^a-z]+/g, '-')}.example`
  }))
  const PurchaseOrders = [], PurchaseOrderItems = [], Invoices = []
  for (let i = 0; i < 60; i++) {
    const ID = String(4500000001 + i), ordered = -Math.floor(next() * 330) - 5, delivery = ordered + 7 + Math.floor(next() * 40)
    let amount = 0
    for (let k = 1; k <= 1 + Math.floor(next() * 3); k++) {
      const [material, text, price] = pick(GOODS), quantity = 1 + Math.floor(next() * (price > 500 ? 6 : 80))
      amount += price * quantity
      PurchaseOrderItems.push({ID: `${ID}-${k * 10}`, order_ID: ID, material, text, quantity, price})
    }
    const status = delivery < -10 ? 'DELIVERED' : delivery < 0 ? 'PARTIAL' : 'ORDERED', supplier = pick(Suppliers).ID
    PurchaseOrders.push({ID, supplier_ID: supplier, costCenter_ID: pick(CENTERS)[0], orderedOn: at(ordered), deliveryOn: at(delivery), status, amount: money(amount), currency: 'EUR'})
    if (status === 'ORDERED') continue
    const received = Math.min(delivery + 3, -1), old = received < -45
    // Every ninth invoice asks for more than was ordered.
    const more = Invoices.length % 9 === 4 ? 1.18 : 1
    Invoices.push({ID: String(5100000001 + Invoices.length), supplier_ID: supplier, order_ID: ID, reference: `R-${2000 + i}`, receivedOn: at(received), dueOn: at(received + 30), amount: money(amount * more), currency: 'EUR', status: old ? 'PAID' : 'OPEN', note: ''})
  }
  // The cases the example workflows are about, whatever the dice say.
  const open = [
    {supplier_ID: '1001', order_ID: '4500000003', note: '', amount: 'same'}, {supplier_ID: '1002', order_ID: '4500000007', note: '', amount: 'more'},
    {supplier_ID: '1005', order_ID: '4500000011', note: '', amount: 'same'}, {supplier_ID: '1004', order_ID: null, note: 'No order number on the invoice.', amount: 940}
  ]
  open.forEach((o, i) => {
    const order = PurchaseOrders.find(p => p.ID === o.order_ID)
    if (order) order.supplier_ID = o.supplier_ID
    for (const v of Invoices) if (order && v.order_ID === order.ID) v.supplier_ID = o.supplier_ID
    Invoices.push({ID: String(5190000001 + i), supplier_ID: o.supplier_ID, order_ID: o.order_ID, reference: `NEW-${i + 1}`, receivedOn: at(-1), dueOn: at(i === 1 ? 2 : 29), amount: o.amount === 'same' ? order.amount : o.amount === 'more' ? money(order.amount * 1.24) : o.amount, currency: 'EUR', status: 'NEW', note: o.note})
  })
  return {CostCenters, Postings, Suppliers, PurchaseOrders, PurchaseOrderItems, Invoices}
}
module.exports = {build}
