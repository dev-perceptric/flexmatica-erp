// Runs a made-up coffee wholesaler for a day and prints pass or fail for each job.
// Usage: node tests/clone/wholesaler.mjs   (needs the app running with its queue workers)
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { call, idOf, must, signIn, waitFor } from './lib.mjs'

const tag = Date.now().toString(36)
const me = await signIn('admin@acme.com')
const scope = { organizationId: me.organizationId, tenantId: me.tenantId }
const post = (url, data) => must(me, 'POST', url, data)
const get = (url) => must(me, 'GET', url)
// The import screen needs a company picked in the top bar, which the app keeps in these cookies.
const chosen = { cookie: `om_selected_tenant=${me.tenantId}; om_selected_org=${me.organizationId}` }
const results = []
const ctx = {}

const skipImport = process.argv.includes('--skip-import')
async function step(name, run) {
  if (skipImport && name.startsWith('Import')) return
  try {
    const note = await run()
    results.push({ name, pass: true, note })
  } catch (error) {
    results.push({ name, pass: false, note: String(error.message).slice(0, 400) })
  }
  const last = results.at(-1)
  console.log(`${last.pass ? 'PASS' : 'FAIL'} ${results.length}. ${name}: ${last.note}`)
}
const expect = (condition, message) => { if (!condition) throw new Error(message) }

async function stock() {
  const { items = [] } = await get(`/api/wms/inventory/balances?warehouseId=${ctx.warehouse}&catalogVariantId=${ctx.small}&page=1&pageSize=20`)
  const sum = (key) => items.reduce((total, item) => total + Number(item[key] ?? 0), 0)
  return { onHand: sum('quantity_on_hand'), reserved: sum('quantity_reserved'), available: sum('quantity_available') }
}

await step('Add a customer and a linked contact', async () => {
  ctx.company = idOf(await post('/api/customers/companies', { ...scope, displayName: `Corner Cafe ${tag}` }))
  ctx.person = idOf(await post('/api/customers/people', { ...scope, firstName: 'Sam', lastName: 'Rivera', displayName: 'Sam Rivera', primaryEmail: `sam-${tag}@example.com`, companyEntityId: ctx.company }))
  const people = await get(`/api/customers/companies/${ctx.company}/people`)
  expect(JSON.stringify(people).includes(ctx.person), 'the contact is not listed under the company')
  return 'contact shows under the company'
})

await step('Add a product with two sizes and prices', async () => {
  ctx.product = idOf(await post('/api/catalog/products', { ...scope, title: `House Blend ${tag}`, sku: `HB-${tag}`, productType: 'configurable', description: 'Medium roast coffee beans for cafes and small shops, packed in two sizes. Notes of cocoa and hazelnut.' }))
  ctx.small = idOf(await post('/api/catalog/variants', { ...scope, productId: ctx.product, name: '1 lb', sku: `HB1-${tag}`, isDefault: true, isActive: true }))
  ctx.large = idOf(await post('/api/catalog/variants', { ...scope, productId: ctx.product, name: '5 lb', sku: `HB5-${tag}`, isActive: true }))
  const kind = (await get('/api/catalog/price-kinds?page=1&pageSize=20')).items.find((item) => !item.is_promotion && !item.isPromotion)
  for (const [variantId, unitPriceNet] of [[ctx.small, 9.5], [ctx.large, 42]]) {
    await post('/api/catalog/prices', { ...scope, productId: ctx.product, variantId, priceKindId: kind.id, currencyCode: 'USD', unitPriceNet, minQuantity: 1 })
  }
  const prices = await get(`/api/catalog/prices?productId=${ctx.product}&page=1&pageSize=20`)
  expect(prices.items.length === 2, `expected 2 prices, found ${prices.items.length}`)
  return 'two sizes, $9.50 and $42.00'
})

await step('Receive 300 bags with an expiry date', async () => {
  ctx.warehouse = idOf(await post('/api/wms/warehouses', { ...scope, name: `Main ${tag}`, code: `M${tag}`, country: 'US', timezone: 'America/New_York', isActive: true }))
  ctx.shelf = idOf(await post('/api/wms/locations', { ...scope, warehouseId: ctx.warehouse, code: `A1-${tag}`, type: 'bin', isActive: true }))
  await post('/api/wms/inventory-profiles', { ...scope, catalogProductId: ctx.product, catalogVariantId: ctx.small, defaultUom: 'pcs', trackLot: true, trackExpiration: true, defaultStrategy: 'fefo', reorderPoint: 50, safetyStock: 10 })
  ctx.lot = idOf(await post('/api/wms/lots', { ...scope, catalogVariantId: ctx.small, sku: `HB1-${tag}`, lotNumber: `LOT-${tag}`, expiresAt: '2027-12-01', status: 'available' }))
  await post('/api/wms/inventory/receive', { ...scope, warehouseId: ctx.warehouse, locationId: ctx.shelf, catalogVariantId: ctx.small, lotId: ctx.lot, quantity: 300, referenceType: 'po', referenceId: randomUUID(), performedBy: me.userId })
  const now = await stock()
  expect(now.onHand === 300, `stock shows ${JSON.stringify(now)}`)
  return 'stock shows 300'
})

await step('Send a quote and turn it into an order', async () => {
  const line = { kind: 'product', productId: ctx.product, productVariantId: ctx.small, name: 'House Blend 1 lb', quantity: 12, currencyCode: 'USD', unitPriceNet: 9.5, unitPriceGross: 9.5, taxRate: 0 }
  ctx.quote = idOf(await post('/api/sales/quotes', { ...scope, customerEntityId: ctx.company, currencyCode: 'USD', lines: [line] }))
  const quote = (await get(`/api/sales/quotes?id=${ctx.quote}`)).items[0]
  const converted = await post('/api/sales/quotes/convert', { quoteId: ctx.quote })
  ctx.order = converted.orderId ?? idOf(converted)
  const order = (await get(`/api/sales/orders?id=${ctx.order}`)).items[0]
  const total = (item) => Number(item.grandTotalGrossAmount ?? item.grand_total_gross_amount)
  expect(total(quote) === 114 && total(order) === 114, `quote ${total(quote)}, order ${total(order)}, expected 114`)
  return 'both total $114.00'
})

await step('Confirming the order reserves the stock', async () => {
  const statuses = (await get('/api/sales/order-statuses?page=1&pageSize=50')).items
  const confirmed = statuses.find((item) => item.value === 'confirmed')
  expect(confirmed, `no confirmed status in ${statuses.map((item) => item.value)}`)
  await must(me, 'PUT', '/api/sales/orders', { id: ctx.order, statusEntryId: confirmed.id })
  const now = await waitFor(async () => { const value = await stock(); return value.reserved === 12 ? value : null })
  expect(now, `stock shows ${JSON.stringify(await stock())}`)
  return '12 reserved, 288 free to sell'
})

await step('Ship 12 bags and see stock drop to 288', async () => {
  const lines = (await get(`/api/sales/order-lines?orderId=${ctx.order}&page=1&pageSize=10`)).items
  const statuses = (await get('/api/sales/shipment-statuses?page=1&pageSize=50')).items
  const shipped = statuses.find((item) => item.value === 'shipped')
  await post('/api/sales/shipments', { ...scope, orderId: ctx.order, shipmentNumber: `SHP-${tag}`, statusEntryId: shipped?.id, shippedAt: new Date().toISOString(), items: [{ orderLineId: lines[0].id, quantity: 12 }] })
  const now = await waitFor(async () => { const value = await stock(); return value.onHand === 288 ? value : null }, 12000)
  expect(now, `shipment saved, but stock still shows ${JSON.stringify(await stock())}`)
  return 'stock shows 288'
})

await step('Create the invoice and record half the payment', async () => {
  const lines = (await get(`/api/sales/order-lines?orderId=${ctx.order}&page=1&pageSize=10`)).items
  const saved = await post('/api/sales/invoices', { ...scope, orderId: ctx.order, invoiceNumber: `INV-${tag}`, currencyCode: 'USD', issueDate: '2026-12-22', subtotalNetAmount: 114, subtotalGrossAmount: 114, grandTotalNetAmount: 114, grandTotalGrossAmount: 114, lines: [{ orderLineId: lines[0].id, name: 'House Blend 1 lb', quantity: 12, currencyCode: 'USD', unitPriceNet: 9.5, unitPriceGross: 9.5, totalNetAmount: 114, totalGrossAmount: 114 }] })
  ctx.invoice = saved.invoiceId ?? idOf(saved)
  await post('/api/sales/payments', { ...scope, orderId: ctx.order, amount: 57, capturedAmount: 57, currencyCode: 'USD', receivedAt: new Date().toISOString(), allocations: [{ orderId: ctx.order, invoiceId: ctx.invoice, amount: 57, currencyCode: 'USD' }] })
  const order = (await get(`/api/sales/orders?id=${ctx.order}`)).items[0]
  const invoice = ((await get(`/api/sales/invoices?id=${ctx.invoice}`)).items ?? [])[0] ?? {}
  const paid = Number(order.paidTotalAmount ?? order.paid_total_amount)
  const due = Number(order.outstandingAmount ?? order.outstanding_amount)
  const invoiceDue = Number(invoice.outstandingAmount ?? invoice.outstanding_amount)
  expect(paid === 57 && due === 57, `order shows paid ${paid}, due ${due}; invoice due ${invoiceDue}`)
  ctx.invoiceDue = invoiceDue
  return 'order shows $57.00 paid and $57.00 due'
})

await step('The invoice balance follows the payment', async () => {
  expect(ctx.invoiceDue === 57, `the invoice shows $${ctx.invoiceDue} due after half was paid, expected $57`)
  return 'the invoice shows $57.00 due'
})

await step('Drop below the reorder point and get an alert', async () => {
  await post('/api/wms/inventory/adjust', { ...scope, warehouseId: ctx.warehouse, locationId: ctx.shelf, catalogVariantId: ctx.small, lotId: ctx.lot, delta: -250, reason: 'Clone test: sell down stock', referenceType: 'manual', referenceId: randomUUID(), performedBy: me.userId })
  const found = await waitFor(async () => JSON.stringify(await get('/api/notifications?page=1&pageSize=50')).includes('wms.inventory.low_stock'))
  const board = JSON.stringify(await get('/api/wms/dashboard/operational'))
  expect(found || board.includes(ctx.small), 'no notification and nothing on the warehouse dashboard')
  return `notification: ${Boolean(found)}, warehouse dashboard: ${board.includes(ctx.small)}`
})

await step('Add a "Roast date" field without code', async () => {
  await post('/api/entities/definitions', { entityId: 'catalog:catalog_product', key: 'roast_date', kind: 'text', configJson: { label: 'Roast date', formEditable: true, listVisible: true, filterable: true } })
  await must(me, 'PUT', '/api/catalog/products', { id: ctx.product, customFields: { roast_date: '2026-12-20' } })
  const product = await waitFor(async () => (await get(`/api/catalog/products?id=${ctx.product}`)).items[0])
  expect(JSON.stringify(product).includes('2026-12-20'), 'the value did not come back')
  return 'saved and read back on the product'
})

await step('Add a "Supplier" record type without code', async () => {
  const entityId = 'user:supplier'
  await post('/api/entities/entities', { entityId, label: 'Supplier', description: 'Who we buy from', showInSidebar: true })
  for (const [key, label] of [['name', 'Name'], ['lead_time_days', 'Lead time (days)']]) {
    await post('/api/entities/definitions', { entityId, key, kind: key === 'name' ? 'text' : 'integer', configJson: { label, formEditable: true, listVisible: true } })
  }
  await post('/api/entities/records', { entityId, values: { name: `Blue Hill Farm ${tag}`, lead_time_days: 14 } })
  const list = await get(`/api/entities/records?entityId=${entityId}&page=1&pageSize=50`)
  expect(JSON.stringify(list).includes(`Blue Hill Farm ${tag}`), 'the supplier is not in the list')
  return 'record type and first supplier saved'
})

await step('Import 1,000 customers from a spreadsheet, without duplicates', async () => {
  const rows = ['Record Id,First Name,Last Name,Email']
  for (let i = 0; i < 1000; i += 1) rows.push(`${tag}-${i},Buyer${i},Import${tag},buyer${i}-${tag}@example.com`)
  const startedAt = new Date()
  const run = async () => {
    const form = new FormData()
    form.set('entityType', 'customers.person')
    form.set('file', new Blob([rows.join('\n')], { type: 'text/csv' }), 'customers.csv')
    const upload = await must(me, 'POST', '/api/sync_excel/upload', form, chosen)
    const started = await must(me, 'POST', '/api/sync_excel/import', { uploadId: upload.uploadId, entityType: upload.entityType, mapping: upload.suggestedMapping, batchSize: 200 }, chosen)
    return waitFor(async () => {
      const state = await must(me, 'GET', `/api/data_sync/runs/${started.runId}`, undefined, chosen)
      return ['completed', 'failed', 'cancelled'].includes(state.status) ? state : null
    }, 480000)
  }
  const first = await run()
  expect(first?.status === 'completed', `first import: ${JSON.stringify(first)?.slice(0, 250)}`)
  const second = await run()
  const { pool } = await countImported(startedAt)
  expect(pool === 1000, `expected 1000 people, found ${pool} (second run ${JSON.stringify(second)?.slice(0, 160)})`)
  return 'imported twice, still exactly 1,000 people'
})

async function countImported(since) {
  const { default: pg } = await import('pg')
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL })
  await db.connect()
  const { rows } = await db.query("select count(*)::int as n from customer_entities where kind='person' and deleted_at is null and created_at >= $1", [since])
  await db.end()
  return { pool: rows[0].n }
}

await step('Portal customer sees only their own records', async () => {
  const other = idOf(await post('/api/customers/companies', { ...scope, displayName: `Rival Cafe ${tag}` }))
  const roles = (await get('/api/customer_accounts/admin/roles?page=1&pageSize=20')).items
  const email = `portal-${tag}@example.com`
  const password = `Cafe-${randomUUID()}!`
  await post('/api/customer_accounts/admin/users', { email, password, displayName: 'Portal Sam', customerEntityId: ctx.company, roleIds: [roles[0].id] })
  const login = await call(null, 'POST', '/api/customer_accounts/login', { email, password, tenantId: me.tenantId })
  expect(login.ok, `portal sign in -> ${login.status} ${JSON.stringify(login.body).slice(0, 200)}`)
  const cookie = login.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ')
  const asCustomer = (url) => call(null, 'GET', url, undefined, { cookie })
  const profile = await asCustomer('/api/customer_accounts/portal/profile')
  expect(profile.ok, `profile -> ${profile.status}`)
  const blocked = []
  for (const url of [`/api/customers/companies/${other}`, '/api/customers/companies?page=1&pageSize=5', '/api/sales/orders?page=1&pageSize=5', '/api/wms/inventory/balances?page=1&pageSize=5']) {
    const attempt = await asCustomer(url)
    blocked.push(attempt.status)
    expect(attempt.status === 401 || attempt.status === 403, `${url} answered ${attempt.status}`)
  }
  return `own profile opens; staff data refused (${blocked.join(', ')})`
})

const orderStatus = async (id) => {
  const order = (await get(`/api/sales/orders?id=${id}`)).items[0]
  return order.status ?? order.statusValue ?? order.status_value
}
const makeOrder = async (quantity) => {
  const order = await post('/api/sales/orders', { ...scope, customerEntityId: ctx.company, currencyCode: 'USD', lines: [{ kind: 'product', productId: ctx.product, productVariantId: ctx.large, name: 'House Blend 5 lb', quantity, currencyCode: 'USD', unitPriceNet: 42, unitPriceGross: 42, taxRate: 0 }] })
  return order.orderId ?? idOf(order)
}

const taskFor = async (orderId) => {
  const list = await get('/api/workflows/tasks?status=PENDING&limit=100&page=1&pageSize=100')
  for (const item of list.data ?? list.items ?? []) {
    const run = await call(me, 'GET', `/api/workflows/instances/${item.workflowInstanceId}`)
    if (JSON.stringify(run.body).includes(orderId)) return item
  }
  return null
}

const rules = await get('/api/approvals/rules')
const setLimit = (salesLimit) => must(me, 'PUT', '/api/approvals/rules', { salesLimit, purchaseLimit: rules.purchaseLimit, allowOwn: rules.allowOwn })
const confirmOrder = async (id) => {
  const statuses = await get('/api/sales/order-statuses?page=1&pageSize=50')
  return call(me, 'PUT', '/api/sales/orders', { id, statusEntryId: statuses.items.find((item) => item.value === 'confirmed').id })
}

await step('An order above the limit is held until someone approves it', async () => {
  await setLimit('1000')
  const id = await makeOrder(100)
  const early = await confirmOrder(id)
  expect(early.status === 422 && /requires approval/.test(JSON.stringify(early.body)), `the $4,200 order was not held: ${early.status}`)
  await must(me, 'PUT', '/api/approvals/requests', { kind: 'sales_order', recordId: id, amount: 4200 })
  const late = await confirmOrder(id)
  expect(late.ok, `after approving: ${late.status} ${JSON.stringify(late.body)}`)
  return 'the order waited for the approval, then went ahead'
})

await step('An order below the limit goes straight through', async () => {
  const small = await confirmOrder(await makeOrder(1))
  expect(small.ok, `the $42 order was held: ${small.status}`)
  return 'the $42 order needed no approval'
})
await setLimit(rules.salesLimit)

await step('A new order gets no approval task that nobody asked for', async () => {
  const id = await makeOrder(1)
  const task = await waitFor(() => taskFor(id), 5000)
  expect(!task, 'the example workflow of Open Mercato still starts for every order')
  return 'no task'
})

await step('The built-in approval workflow still works', async () => {
  const id = await makeOrder(100)
  const before = new Set(((await get('/api/workflows/tasks?status=PENDING&limit=100')).data ?? []).map((item) => item.id))
  await post('/api/workflows/instances', { workflowId: 'sales.order-approval', initialContext: { orderId: id } })
  const waiting = await waitFor(async () => (await orderStatus(id)) === 'pending_approval', 12000)
  expect(waiting, `the order status is ${await orderStatus(id)}`)
  const task = ((await get('/api/workflows/tasks?status=PENDING&limit=100')).data ?? []).find((item) => !before.has(item.id))
  expect(task, 'no new approval task')
  // The built-in flow doesn't say who approves, so the task has to be given to someone first.
  await post(`/api/workflows/tasks/${task.id}/reassign`, { assignedTo: me.userId, assignee: me.userId, toUserId: me.userId, reason: 'Clone test' })
  await post(`/api/workflows/tasks/${task.id}/complete`, { formData: { decision: 'approve', comments: 'Clone test' } })
  const done = await waitFor(async () => (await orderStatus(id)) === 'approved')
  expect(done, `after approving, the order status is ${await orderStatus(id)}`)
  return 'the order waited, then moved to approved'
})

const out = path.resolve(import.meta.dirname, 'results-wholesaler.json')
fs.writeFileSync(out, JSON.stringify({ ranAt: new Date().toISOString(), results }, null, 2))
console.log(`\n${results.filter((item) => item.pass).length} of ${results.length} passed`)
