// Checks that shipping keeps stock right. Each case uses its own product and order, so they run side by side.
// Usage: node tests/clone/stock.mjs   (needs the app running with its queue workers, and DATABASE_URL)
// Set OTHER_EMAIL and OTHER_PASSWORD to an admin of a second company to check that companies stay separate.
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { call, idOf, must, signIn, waitFor } from './lib.mjs'

const tag = Date.now().toString(36)
const me = await signIn('admin@acme.com')
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 4 })
const expect = (condition, message) => { if (!condition) throw new Error(message) }

function shop(session) {
  const scope = { organizationId: session.organizationId, tenantId: session.tenantId }
  const post = (url, data) => must(session, 'POST', url, data)
  const get = (url) => must(session, 'GET', url)
  const statusId = async (kind, value) => (await get(`/api/sales/${kind}-statuses?page=1&pageSize=50`)).items.find((item) => item.value === value)?.id

  return {
    scope, post, get, statusId,
    async product(name, { onHand = 0, lots = 1 } = {}) {
      const code = `${name}-${tag}`
      const product = idOf(await post('/api/catalog/products', { ...scope, title: `Test ${code}`, sku: code, productType: 'configurable', description: 'A made-up product used to check that shipping keeps the stock numbers right in every case.' }))
      const variant = idOf(await post('/api/catalog/variants', { ...scope, productId: product, name: 'One', sku: `${code}-1`, isDefault: true, isActive: true }))
      const warehouse = idOf(await post('/api/wms/warehouses', { ...scope, name: code, code, country: 'US', timezone: 'America/New_York', isActive: true }))
      const shelves = []
      for (let i = 0; i < lots; i += 1) {
        const shelf = idOf(await post('/api/wms/locations', { ...scope, warehouseId: warehouse, code: `S${i}-${code}`, type: 'bin', isActive: true }))
        shelves.push(shelf)
        if (onHand) await post('/api/wms/inventory/receive', { ...scope, warehouseId: warehouse, locationId: shelf, catalogVariantId: variant, quantity: onHand / lots, referenceType: 'po', referenceId: randomUUID(), performedBy: session.userId })
      }
      return { product, variant, warehouse, shelves }
    },
    async order(item, quantity, { confirm = true } = {}) {
      const body = await post('/api/sales/orders', { ...scope, currencyCode: 'USD', lines: [{ kind: 'product', productId: item.product, productVariantId: item.variant, name: 'Test', quantity, currencyCode: 'USD', unitPriceNet: 5, unitPriceGross: 5, taxRate: 0 }] })
      const id = body.orderId ?? idOf(body)
      const line = (await get(`/api/sales/order-lines?orderId=${id}&page=1&pageSize=10`)).items[0].id
      if (confirm) await must(session, 'PUT', '/api/sales/orders', { id, statusEntryId: await statusId('order', 'confirmed') })
      return { id, line }
    },
    ship: async (order, quantity, extra = {}) => call(session, 'POST', '/api/sales/shipments', { ...scope, orderId: order.id, shipmentNumber: `S-${randomUUID().slice(0, 8)}`, items: [{ orderLineId: order.line, quantity }], ...extra }),
    edit: async (order, id, data) => call(session, 'PUT', '/api/sales/shipments', { ...scope, id, orderId: order.id, ...data }),
    remove: async (order, id) => call(session, 'DELETE', `/api/sales/shipments`, { ...scope, id, orderId: order.id }),
    async undo(response) {
      const header = response.headers.get('x-om-operation')
      const { undoToken } = JSON.parse(decodeURIComponent(header.slice(header.indexOf(':') + 1)))
      return must(session, 'POST', '/api/audit_logs/audit-logs/actions/undo', { undoToken })
    },
    async stock(item) {
      const { items = [] } = await get(`/api/wms/inventory/balances?catalogVariantId=${item.variant}&page=1&pageSize=50`)
      const sum = (key) => items.reduce((total, row) => total + Number(row[key] ?? 0), 0)
      return { onHand: sum('quantity_on_hand'), held: sum('quantity_reserved') + sum('quantity_allocated') }
    },
    // Waits for the numbers, then checks they stay put, so a late second count is caught.
    async settles(item, onHand, held, label) {
      const good = (now) => now.onHand === onHand && now.held === held
      const found = await waitFor(async () => good(await this.stock(item)), 12000)
      if (found) await new Promise((done) => setTimeout(done, 1500))
      const now = await this.stock(item)
      expect(good(now), `${label}: expected ${onHand} in stock and ${held} held, got ${now.onHand} and ${now.held}`)
    },
  }
}

const s = shop(me)
const ok = (response) => { expect(response.ok, `-> ${response.status} ${JSON.stringify(response.body).slice(0, 200)}`); return response }
const shipmentId = (response) => response.body.shipmentId ?? idOf(response.body)
const products = []
const make = async (...args) => { const item = await s.product(...args); products.push(item.variant); return item }

const cases = {
  'Shipping the whole order lowers stock and clears the hold': async () => {
    const item = await make('full', { onHand: 300 })
    const order = await s.order(item, 12)
    await s.settles(item, 300, 12, 'after confirming')
    ok(await s.ship(order, 12, { statusEntryId: await s.statusId('shipment', 'shipped') }))
    await s.settles(item, 288, 0, 'after shipping')
  },
  'Shipping part of an order lowers only that part': async () => {
    const item = await make('part', { onHand: 300 })
    const order = await s.order(item, 12)
    await s.settles(item, 300, 12, 'after confirming')
    ok(await s.ship(order, 5))
    await s.settles(item, 295, 7, 'after shipping 5')
    ok(await s.ship(order, 5))
    await s.settles(item, 290, 2, 'after shipping 5 more')
    ok(await s.ship(order, 2))
    await s.settles(item, 288, 0, 'after shipping the rest')
  },
  'Changing the quantity moves stock by the difference': async () => {
    const item = await make('edit', { onHand: 100 })
    const order = await s.order(item, 12)
    await s.settles(item, 100, 12, 'after confirming')
    const id = shipmentId(ok(await s.ship(order, 5)))
    await s.settles(item, 95, 7, 'after shipping 5')
    ok(await s.edit(order, id, { items: [{ orderLineId: order.line, quantity: 8 }] }))
    await s.settles(item, 92, 4, 'after changing to 8')
    ok(await s.edit(order, id, { items: [{ orderLineId: order.line, quantity: 3 }] }))
    await s.settles(item, 97, 9, 'after changing to 3')
    ok(await s.edit(order, id, { carrierName: 'UPS' }))
    await s.settles(item, 97, 9, 'after changing only the carrier')
  },
  'Deleting a shipment puts stock back, and undo takes it out again': async () => {
    const item = await make('undo', { onHand: 100 })
    const order = await s.order(item, 12)
    await s.settles(item, 100, 12, 'after confirming')
    const id = shipmentId(ok(await s.ship(order, 12)))
    await s.settles(item, 88, 0, 'after shipping')
    const removed = ok(await s.remove(order, id))
    await s.settles(item, 100, 12, 'after deleting')
    await s.undo(removed)
    await s.settles(item, 88, 0, 'after undoing the delete')
    ok(await s.remove(order, id))
    await s.settles(item, 100, 12, 'after deleting again')
    const again = ok(await s.ship(order, 12))
    await s.settles(item, 88, 0, 'after shipping again')
    await s.undo(again)
    await s.settles(item, 100, 12, 'after undoing the shipment')
  },
  'Pending and packed goods stay in stock until they leave': async () => {
    const item = await make('pend', { onHand: 50 })
    const order = await s.order(item, 4)
    await s.settles(item, 50, 4, 'after confirming')
    const id = shipmentId(ok(await s.ship(order, 4, { statusEntryId: await s.statusId('shipment', 'pending') })))
    await s.settles(item, 50, 4, 'while pending')
    ok(await s.edit(order, id, { statusEntryId: await s.statusId('shipment', 'packed') }))
    await s.settles(item, 50, 4, 'while packed')
    ok(await s.edit(order, id, { statusEntryId: await s.statusId('shipment', 'shipped') }))
    await s.settles(item, 46, 0, 'once shipped')
    ok(await s.edit(order, id, { statusEntryId: await s.statusId('shipment', 'delivered') }))
    await s.settles(item, 46, 0, 'once delivered')
    ok(await s.edit(order, id, { statusEntryId: await s.statusId('shipment', 'canceled') }))
    await s.settles(item, 50, 4, 'once canceled')
  },
  'New stock is not held for goods that already shipped': async () => {
    const item = await make('again', { onHand: 20 })
    const order = await s.order(item, 12)
    await s.settles(item, 20, 12, 'after confirming')
    ok(await s.ship(order, 10))
    await s.settles(item, 10, 2, 'after shipping 10')
    const staging = idOf(await s.post('/api/wms/locations', { ...s.scope, warehouseId: item.warehouse, code: `IN-${tag}`, type: 'staging', isActive: true }))
    const asn = idOf(await s.post('/api/wms/asns', { ...s.scope, warehouseId: item.warehouse, expectedAt: new Date().toISOString(), lines: [{ catalogVariantId: item.variant, expectedQty: 30 }] }))
    const line = (await db.query('select id from wms_receiving_lines where asn_id=$1', [asn])).rows[0]
    await s.post(`/api/wms/asns/${asn}/receive`, { ...s.scope, asnId: asn, lineId: line.id, receivedQty: 30, targetReceivedQty: 30, targetStagingLocationId: staging, qcStatus: 'passed', performedBy: me.userId })
    await s.settles(item, 40, 2, 'after receiving 30')
  },
  'Shipping more than there is gets a clear answer': async () => {
    const item = await make('short', { onHand: 5 })
    const order = await s.order(item, 12)
    await s.settles(item, 5, 5, 'after confirming')
    const refused = await s.ship(order, 12)
    expect(refused.status === 422 && /5/.test(refused.body.error ?? ''), `expected a clear refusal, got ${refused.status} ${JSON.stringify(refused.body)}`)
    await s.settles(item, 5, 5, 'after the refusal')
    ok(await s.ship(order, 5))
    await s.settles(item, 0, 0, 'after shipping the 5 there are')
  },
  'Stock held for another order is not taken': async () => {
    const item = await make('other', { onHand: 10 })
    const first = await s.order(item, 10)
    await s.settles(item, 10, 10, 'after the first order')
    const second = await s.order(item, 3)
    const refused = await s.ship(second, 3)
    expect(refused.status === 422, `expected a refusal, got ${refused.status}`)
    ok(await s.ship(first, 10))
    await s.settles(item, 0, 0, 'after the first order ships')
  },
  'An order that was never confirmed can ship too': async () => {
    const item = await make('draft', { onHand: 30 })
    const order = await s.order(item, 6, { confirm: false })
    ok(await s.ship(order, 4))
    await s.settles(item, 26, 0, 'after shipping 4')
  },
  'Goods on several shelves come off each shelf': async () => {
    const item = await make('shelf', { onHand: 30, lots: 3 })
    const order = await s.order(item, 25)
    await s.settles(item, 30, 25, 'after confirming')
    const id = shipmentId(ok(await s.ship(order, 25)))
    await s.settles(item, 5, 0, 'after shipping')
    ok(await s.remove(order, id))
    await s.settles(item, 30, 25, 'after deleting')
  },
  'Products without stock tracking still ship': async () => {
    const item = await make('free')
    const order = await s.order(item, 2, { confirm: false })
    ok(await s.ship(order, 2))
    await s.settles(item, 0, 0, 'after shipping')
  },
  'Shipments saved at the same moment are each counted once': async () => {
    const item = await make('race', { onHand: 100 })
    const orders = []
    for (let i = 0; i < 40; i += 5) orders.push(...(await Promise.all(Array.from({ length: 5 }, () => s.order(item, 2)))))
    await s.settles(item, 100, 80, 'after confirming')
    const saved = await Promise.all(orders.map((order) => s.ship(order, 2)))
    saved.forEach(ok)
    await s.settles(item, 20, 0, 'after shipping 40 orders at once')
  },
  'A box of 12 takes 12 out of stock': async () => {
    const item = await make('box', { onHand: 100 })
    const order = await s.order(item, 2, { confirm: false })
    await db.query('update sales_order_lines set normalized_quantity = 24 where id = $1', [order.line])
    await must(me, 'PUT', '/api/sales/orders', { id: order.id, statusEntryId: await s.statusId('order', 'confirmed') })
    await s.settles(item, 100, 24, 'after confirming two boxes')
    ok(await s.ship(order, 1))
    await s.settles(item, 88, 12, 'after shipping one box')
  },
  'Undo is refused when the goods are no longer there': async () => {
    const item = await make('late', { onHand: 10 })
    const first = await s.order(item, 10)
    await s.settles(item, 10, 10, 'after confirming')
    const id = shipmentId(ok(await s.ship(first, 10)))
    const removed = ok(await s.remove(first, id))
    ok(await call(me, 'PUT', '/api/sales/orders', { id: first.id, statusEntryId: await s.statusId('order', 'canceled') }))
    await s.settles(item, 10, 0, 'after cancelling')
    const second = await s.order(item, 10)
    await s.settles(item, 10, 10, 'after the second order')
    ok(await s.ship(second, 10))
    const undone = await s.undo(removed).then(() => 'went through', (error) => error.message)
    expect(/422/.test(undone), `expected a refusal, got ${undone}`)
    await s.settles(item, 0, 0, 'after the refused undo')
  },
  'Stock history names the shipment and the person': async () => {
    const item = await make('who', { onHand: 9 })
    const order = await s.order(item, 2)
    await s.settles(item, 9, 2, 'after confirming')
    ok(await s.ship(order, 2, { shipmentNumber: `WHO-${tag}` }))
    await s.settles(item, 7, 0, 'after shipping')
    const { rows } = await db.query("select reason, performed_by, quantity::float from wms_inventory_movements where catalog_variant_id=$1 and reference_type='so'", [item.variant])
    expect(rows.length === 1 && rows[0].reason === `Shipment WHO-${tag}: shipped` && rows[0].performed_by === me.userId && rows[0].quantity === -2, JSON.stringify(rows))
  },
  'A failed stock update is tried again in the background': async () => {
    const item = await make('retry', { onHand: 20 })
    const order = await s.order(item, 8)
    await s.settles(item, 20, 8, 'after confirming')
    const setDeleted = (value) => db.query('update wms_warehouse_locations set deleted_at = $2 where id = $1', [item.shelves[0], value])
    await setDeleted(new Date())
    ok(await s.ship(order, 5))
    await setDeleted(null)
    await waitFor(async () => (await s.stock(item)).onHand === 15, 30000)
    await s.settles(item, 15, 3, 'after the shelf is back')
  },
  'Deleting an order frees what it held': async () => {
    const item = await make('gone', { onHand: 10 })
    const order = await s.order(item, 6)
    await s.settles(item, 10, 6, 'after confirming')
    const removed = ok(await call(me, 'DELETE', `/api/sales/orders?id=${order.id}`, { id: order.id }))
    await s.settles(item, 10, 0, 'after deleting the order')
    await s.undo(removed)
    await s.settles(item, 10, 6, 'after undoing the delete')
  },
}

if (process.env.OTHER_EMAIL) {
  cases['Another company cannot ship or see this stock'] = async () => {
    const item = await make('ours', { onHand: 7 })
    const order = await s.order(item, 3)
    await s.settles(item, 7, 3, 'after confirming')
    const them = shop(await signIn(process.env.OTHER_EMAIL, process.env.OTHER_PASSWORD))
    for (const extra of [{}, s.scope]) {
      const tried = await them.ship(order, 99, extra)
      expect(!tried.ok && !/ours|up to/.test(JSON.stringify(tried.body)), `got ${tried.status} ${JSON.stringify(tried.body)}`)
    }
    await s.settles(item, 7, 3, 'after another company tried')
  }
}

const only = process.argv[2]
const names = Object.keys(cases).filter((name) => !only || name.includes(only))
const results = await Promise.all(names.map(async (name) => {
  try { await cases[name](); return [true, name] } catch (error) { return [false, `${name}\n     ${String(error.message).slice(0, 300)}`] }
}))

// The history must add up to the count, and the holds must add up to what is held.
const { rows: drift } = await db.query(`
  select b.catalog_variant_id, sum(b.quantity_on_hand)::float as counted, sum(b.quantity_reserved)::float as held,
    (select coalesce(sum(m.quantity),0)::float from wms_inventory_movements m where m.catalog_variant_id = b.catalog_variant_id and m.type in ('receipt','adjust')) as history,
    (select coalesce(sum(r.quantity),0)::float from wms_inventory_reservations r where r.catalog_variant_id = b.catalog_variant_id and r.status='active') as holds
  from wms_inventory_balances b where b.catalog_variant_id = any($1) group by 1`, [products])
const off = drift.filter((row) => Math.abs(row.counted - row.history) > 1e-6 || Math.abs(row.held - row.holds) > 1e-6)
if (!only) results.push([off.length === 0, `Stock history adds up to the count (${drift.length} products)${off.length ? ` ${JSON.stringify(off)}` : ''}`])
await db.end()

for (const [pass, name] of results) console.log(`${pass ? 'PASS' : 'FAIL'} ${name}`)
const failed = results.filter(([pass]) => !pass).length
console.log(`${results.length - failed} of ${results.length} passed`)
process.exit(failed ? 1 : 0)
