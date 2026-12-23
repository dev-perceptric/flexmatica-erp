// What the checks need to run a small shop: products with stock, orders, shipments, payments and returns.
import { randomUUID } from 'node:crypto'
import { call, idOf, must, signIn, waitFor } from './lib.mjs'

export const tag = Date.now().toString(36)
export const expect = (condition, message) => { if (!condition) throw new Error(message) }
export const same = (found, wanted, label) => expect(Math.abs(Number(found) - wanted) < 0.005, `${label}: expected ${wanted}, got ${found}`)
export const show = (response) => `${response.status} ${JSON.stringify(response.body).slice(0, 240)}`
export const ok = (response) => { expect(response.ok, show(response)); return response }
export const operationOf = (response) => {
  const header = response.headers.get('x-om-operation')
  return JSON.parse(decodeURIComponent(header.slice(header.indexOf(':') + 1)))
}

export function shop(session) {
  const scope = { organizationId: session.organizationId, tenantId: session.tenantId }
  const post = (url, data) => must(session, 'POST', url, data)
  const get = (url) => must(session, 'GET', url)
  const statusId = async (kind, value) => (await get(`/api/sales/${kind}-statuses?page=1&pageSize=50`)).items.find((item) => item.value === value)?.id

  return {
    scope, post, get, statusId,
    /** Signs in as a new made-up user who may do only what `features` says. */
    async staff(name, features) {
      const email = `${name.toLowerCase()}-${tag}@example.com`; const password = `Made-up-${randomUUID().slice(0, 12)}1!`; const role = `${name} ${tag}`
      await post('/api/auth/roles', { name: role })
      const roleId = (await get(`/api/auth/roles?search=${encodeURIComponent(role)}&page=1&pageSize=5`)).items[0].id
      await must(session, 'PUT', '/api/auth/roles/acl', { roleId, features })
      await post('/api/auth/users', { email, password, name: `${name} ${tag}`, organizationId: session.organizationId, roles: [role] })
      return { ...(await signIn(email, password)), email, password, name: `${name} ${tag}` }
    },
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
    async order(item, quantity, { confirm = true, price = 5, ...extra } = {}) {
      const body = await post('/api/sales/orders', { ...scope, currencyCode: 'USD', lines: [{ kind: 'product', productId: item.product, productVariantId: item.variant, name: 'Test', quantity, currencyCode: 'USD', unitPriceNet: price, unitPriceGross: price, taxRate: 0 }], ...extra })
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
    pay: async (orderId, amount, extra = {}) => call(session, 'POST', '/api/sales/payments', { ...scope, orderId, amount, capturedAmount: amount, currencyCode: 'USD', receivedAt: new Date().toISOString(), ...extra }),
    sendBack: async (order, quantity) => call(session, 'POST', '/api/sales/returns', { ...scope, orderId: order.id, lines: [{ orderLineId: order.line, quantity }] }),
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

/** Runs the cases side by side, `alone` ones after that, and ends the process with the result. */
export async function runCases(cases, { alone = [], atOnce = 6, done = async () => {} } = {}) {
  const only = process.argv[2]
  const names = Object.keys(cases).filter((name) => !only || name.includes(only))
  const problems = new Map()
  const run = async (name) => { try { await cases[name]() } catch (error) { problems.set(name, String(error.message || error.stack).slice(0, 700)) } }
  const queue = names.filter((name) => !alone.includes(name))
  await Promise.all(Array.from({ length: atOnce }, async () => { while (queue.length) await run(queue.shift()) }))
  for (const name of names.filter((entry) => alone.includes(entry))) await run(name)
  for (const name of names) console.log(problems.has(name) ? `FAIL ${name}\n     ${problems.get(name)}` : `PASS ${name}`)
  console.log(`${names.length - problems.size} of ${names.length} passed`)
  await done()
  process.exit(problems.size ? 1 : 0)
}
