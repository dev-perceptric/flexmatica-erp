// Checks approvals: which orders have to wait, who can approve them, and what happens when a total changes.
// Usage: node tests/clone/approvals.mjs   (needs the app running with its queue workers, and DATABASE_URL)
// Set OTHER_EMAIL and OTHER_PASSWORD to an admin of a second company to check that companies stay separate.
// The limits used here are a million or more, so other checks can run at the same time without meeting them.
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { call, signIn, waitFor } from './lib.mjs'
import { expect, ok, operationOf, runCases, same, shop, show, tag } from './shop.mjs'

const me = await signIn('admin@acme.com')
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 4 })
const s = shop(me)
const on = (session) => ({
  get: (path) => call(session, 'GET', `/api/${path}`),
  post: (path, body) => call(session, 'POST', `/api/${path}`, body),
  put: (path, body, headers) => call(session, 'PUT', `/api/${path}`, body, headers),
  remove: (path) => call(session, 'DELETE', `/api/${path}`),
})
const boss = on(me)
const [clerk, manager] = await Promise.all([
  s.staff('Clerk', ['sales.*', 'purchasing.*', 'catalog.*', 'customers.*', 'wms.*', 'invoicing.*']),
  s.staff('Manager', ['sales.*', 'purchasing.*', 'approvals.*', 'audit_logs.*', 'notifications.*']),
])
const [asClerk, asManager] = [on(clerk), on(manager)]

const MILLION = 1_000_000
const rules = (changes = {}) => boss.put('approvals/rules', { salesLimit: String(MILLION), purchaseLimit: String(MILLION), allowOwn: true, ...changes })
const before = ok(await boss.get('approvals/rules')).body
ok(await rules())

const refused = (response, status, words) => expect(response.status === status && JSON.stringify(response.body).toLowerCase().includes(words.toLowerCase()), `wanted ${status} "${words}", got ${show(response)}`)
const status = async (kind, recordId, who = boss) => ok(await who.get(`approvals/status?kind=${kind}&recordId=${recordId}`)).body
const ask = (kind, recordId, note, who = asClerk) => who.post('approvals/requests', { kind, recordId, note })
const decide = (request, decision, amount, who = asManager, extra = {}) => who.put(`approvals/requests/${request.id}`, { decision, amount, ...extra })
const requestOf = async (kind, id) => (await status(kind, id)).request

const statusId = { confirmed: await s.statusId('order', 'confirmed'), approved: await s.statusId('order', 'approved'), draft: await s.statusId('order', 'draft') }
const confirm = (id, who = boss) => who.put('sales/orders', { id, statusEntryId: statusId.confirmed })
const item = await s.product('Approve', { onHand: 50 })
const sale = (total, extra = {}) => s.order(item, 1, { confirm: false, price: total, ...extra })
const supplierId = ok(await boss.post('purchasing/suppliers', { name: `Approve ${tag}` })).body.id
const buyBody = (unitCost, extra = {}) => ({ supplierId, currencyCode: 'USD', lines: [{ name: 'Machine', quantity: 1, unitCost }], ...extra })
const buy = async (unitCost, who = asClerk, extra = {}) => ok(await who.post('purchasing/orders', buyBody(unitCost, extra))).body.id
const place = (id, who = asClerk) => who.post(`purchasing/orders/${id}/status`, { step: 'place' })
const buyView = async (id) => ok(await boss.get(`purchasing/orders/${id}`)).body.order
const reprice = async (id, unitCost, who) => {
  const { lines } = await buyView(id)
  return who.put(`purchasing/orders/${id}`, buyBody(unitCost, { lines: [{ id: lines[0].id, name: 'Machine', quantity: 1, unitCost }] }))
}

const cases = {
  'A sales order at the limit goes ahead, and one above it waits': async () => {
    const [atLimit, above] = [await sale(MILLION), await sale(MILLION + 0.01)]
    expect((await status('sales_order', atLimit.id)).state === null, 'the order at the limit has a notice')
    ok(await confirm(atLimit.id))
    expect((await status('sales_order', above.id)).state === 'needed', 'the order above it has no notice')
    refused(await confirm(above.id), 422, 'requires approval')
    refused(await boss.put('sales/orders', { id: above.id, statusEntryId: statusId.approved }), 422, 'requires approval')
  },
  'An order that waits can’t be shipped or invoiced': async () => {
    const order = await sale(2 * MILLION)
    refused(await s.ship(order, 1), 422, 'requires approval')
    refused(await boss.post('invoicing/invoices', { orderId: order.id }), 422, 'requires approval')
  },
  'Someone asks, a manager approves, and the order goes ahead': async () => {
    const order = await sale(2 * MILLION)
    const asked = ok(await ask('sales_order', order.id, `Big customer ${tag}`)).body
    const waiting = await status('sales_order', order.id, asClerk)
    expect(waiting.state === 'waiting' && waiting.request.note === `Big customer ${tag}` && waiting.request.requestedBy === clerk.name && waiting.canWithdraw && !waiting.canDecide && !waiting.canAsk, JSON.stringify(waiting))
    refused(await confirm(order.id), 422, 'requires approval')
    ok(await decide(asked, 'approve', 2 * MILLION))
    const approved = await status('sales_order', order.id)
    expect(approved.state === 'approved' && approved.request.decidedBy === manager.name, JSON.stringify(approved)); same(approved.approvedUpTo, 2 * MILLION, 'approved up to')
    ok(await confirm(order.id)); ok(await s.ship(order, 1)); ok(await boss.post('invoicing/invoices', { orderId: order.id }))
  },
  'A declined order stays put, shows why, and can be asked for again': async () => {
    const order = await sale(2 * MILLION)
    const asked = ok(await ask('sales_order', order.id, '')).body
    ok(await decide(asked, 'decline', 2 * MILLION, asManager, { reason: 'Too much credit' }))
    const view = await status('sales_order', order.id, asClerk)
    expect(view.state === 'declined' && view.request.reason === 'Too much credit' && view.canAsk, JSON.stringify(view))
    refused(await confirm(order.id), 422, 'requires approval')
    refused(await decide(asked, 'approve', 2 * MILLION), 409, 'already been made')
    ok(await ask('sales_order', order.id, 'Please look again'))
    expect((await status('sales_order', order.id)).state === 'waiting', 'it is not waiting again')
  },
  'A higher total needs a new approval, and a lower one does not': async () => {
    const order = await sale(2 * MILLION)
    ok(await decide(ok(await ask('sales_order', order.id)).body, 'approve', 2 * MILLION))
    const line = (await s.get(`/api/sales/order-lines?orderId=${order.id}&page=1&pageSize=10`)).items[0]
    const setPrice = (price) => boss.put('sales/order-lines', { ...s.scope, id: line.id, orderId: order.id, quantity: 1, currencyCode: 'USD', unitPriceNet: price, unitPriceGross: price })
    ok(await setPrice(1.5 * MILLION))
    expect((await status('sales_order', order.id)).state === 'approved', 'a lower total lost its approval')
    ok(await setPrice(3 * MILLION))
    const raised = await status('sales_order', order.id)
    expect(raised.state === 'raised' && raised.canAsk, JSON.stringify(raised)); same(raised.total, 3 * MILLION, 'total')
    refused(await confirm(order.id), 422, 'requires approval')
    ok(await decide(ok(await ask('sales_order', order.id)).body, 'approve', 3 * MILLION)); ok(await confirm(order.id))
  },
  'An approval for an old total is refused': async () => {
    const id = await buy(2 * MILLION)
    const asked = ok(await ask('purchase_order', id)).body
    ok(await reprice(id, 4 * MILLION, asClerk))
    refused(await decide(asked, 'approve', 2 * MILLION), 409, 'order total has changed')
    ok(await decide(asked, 'approve', 4 * MILLION)); ok(await place(id))
  },
  'A new order can’t start as confirmed above the limit': async () => {
    const lines = [{ kind: 'product', productId: item.product, productVariantId: item.variant, name: 'Test', quantity: 3, currencyCode: 'USD', unitPriceNet: MILLION, unitPriceGross: MILLION, taxRate: 0 }]
    const make = (price, statusEntryId) => boss.post('sales/orders', { ...s.scope, currencyCode: 'USD', statusEntryId, lines: lines.map((line) => ({ ...line, unitPriceNet: price, unitPriceGross: price })) })
    refused(await make(MILLION, statusId.confirmed), 422, 'draft')
    ok(await make(MILLION, statusId.draft)); ok(await make(10, statusId.confirmed))
  },
  'A purchase order above the limit can’t be placed until it is approved': async () => {
    const id = await buy(MILLION + 1)
    refused(await place(id), 422, 'requires approval')
    expect((await buyView(id)).status === 'draft', 'it was placed')
    ok(await decide(ok(await ask('purchase_order', id)).body, 'approve', MILLION + 1)); ok(await place(id))
    const small = await buy(MILLION); ok(await place(small))
  },
  'Raising a placed purchase order needs someone who may approve': async () => {
    const id = await buy(10); ok(await place(id))
    refused(await reprice(id, 2 * MILLION, asClerk), 422, 'approval limit'); same((await buyView(id)).total, 10, 'total after the refusal')
    ok(await reprice(id, 20, asClerk))
    ok(await reprice(id, 2 * MILLION, asManager))
    const view = await status('purchase_order', id)
    expect(view.state === 'approved' && view.request.decidedBy === manager.name, JSON.stringify(view))
    ok(await reprice(id, 1.9 * MILLION, asClerk))
  },
  'Amounts in another currency are compared in the company’s own, and need a look when there is no rate': async () => {
    const pesos = await buy(2 * MILLION, asClerk, { currencyCode: 'MXN', exchangeRate: '0.05' })
    ok(await place(pesos))
    const pounds = await buy(0.9 * MILLION, asClerk, { currencyCode: 'GBP', exchangeRate: '1.3' })
    refused(await place(pounds), 422, 'requires approval')
    const unknown = await s.order(item, 1, { confirm: false, price: 5, currencyCode: 'ISK' }).catch(() => null)
    if (unknown) expect((await status('sales_order', unknown.id)).state === 'needed', 'an order without a rate went through')
  },
  'A low exchange rate typed by hand does not avoid approval': async () => {
    const id = await buy(0.9 * MILLION, asClerk, { currencyCode: 'EUR', exchangeRate: '0.0001' })
    refused(await place(id), 422, 'requires approval')
  },
  'A packed shipment can’t leave once its order needs approval': async () => {
    const order = await sale(10); const [packed, shipped] = await Promise.all(['packed', 'shipped'].map((value) => s.statusId('shipment', value)))
    const made = ok(await s.ship(order, 1, { statusEntryId: packed })).body; const id = made.shipmentId ?? made.id
    await db.query('update sales_orders set grand_total_net_amount = $2, grand_total_gross_amount = $2 where id = $1', [order.id, 2 * MILLION])
    refused(await s.edit(order, id, { statusEntryId: shipped }), 422, 'requires approval')
    refused(await s.edit(order, id, { documentStatusEntryId: statusId.confirmed }), 422, 'requires approval')
    ok(await s.edit(order, id, { carrierName: 'UPS' }))
    ok(await asManager.put('approvals/requests', { kind: 'sales_order', recordId: order.id, amount: 2 * MILLION })); ok(await s.edit(order, id, { statusEntryId: shipped }))
  },
  'A payment is fine, but it can’t confirm an order that waits': async () => {
    const order = await sale(2 * MILLION)
    refused(await s.pay(order.id, 5, { documentStatusEntryId: statusId.confirmed }), 422, 'requires approval')
    const paid = ok(await s.pay(order.id, 5)).body
    refused(await boss.put('sales/payments', { ...s.scope, id: paid.paymentId ?? paid.id, documentStatusEntryId: statusId.confirmed }), 422, 'requires approval')
  },
  'Only people with the permission can approve': async () => {
    const order = await sale(2 * MILLION); const asked = ok(await ask('sales_order', order.id)).body
    refused(await decide(asked, 'approve', 2 * MILLION, asClerk), 403, '')
    refused(await asClerk.put('approvals/requests', { kind: 'sales_order', recordId: order.id, amount: 2 * MILLION }), 403, '')
    for (const path of ['approvals/requests', 'approvals/rules']) refused(await asClerk.get(path), 403, '')
    refused(await asClerk.put('approvals/rules', { salesLimit: null, purchaseLimit: null, allowOwn: true }), 403, '')
    const packer = on(await s.staff('Packer', ['wms.*']))
    refused(await packer.get(`approvals/status?kind=sales_order&recordId=${order.id}`), 404, '')
    refused(await packer.post('approvals/requests', { kind: 'sales_order', recordId: order.id }), 404, '')
    expect((await call(null, 'GET', '/api/approvals/requests')).status === 401, 'open to anyone')
  },
  'An approver can approve an order nobody asked about': async () => {
    const order = await sale(2 * MILLION)
    ok(await asManager.put('approvals/requests', { kind: 'sales_order', recordId: order.id, amount: 2 * MILLION })); ok(await confirm(order.id))
  },
  'Only one request waits at a time, and only the person who asked can take it back': async () => {
    const order = await sale(2 * MILLION)
    const sent = await Promise.all([ask('sales_order', order.id), ask('sales_order', order.id), ask('sales_order', order.id)])
    expect(sent.filter((one) => one.ok).length === 1, sent.map((one) => one.status).join(' '))
    const { id } = sent.find((one) => one.ok).body
    refused(await asManager.remove(`approvals/requests/${id}`), 403, 'Only the requester')
    ok(await asClerk.remove(`approvals/requests/${id}`))
    expect((await status('sales_order', order.id)).state === 'needed', 'it is still waiting')
    const small = await sale(5); refused(await ask('sales_order', small.id), 422, 'does not require')
  },
  'Undo takes an approval back, and redo gives it again': async () => {
    const order = await sale(2 * MILLION); const asked = ok(await ask('sales_order', order.id)).body
    const approved = ok(await decide(asked, 'approve', 2 * MILLION))
    await shop(manager).undo(approved)
    expect((await status('sales_order', order.id)).state === 'waiting', 'it is still approved'); refused(await confirm(order.id), 422, 'requires approval')
    ok(await asManager.post('audit_logs/audit-logs/actions/redo', { logId: operationOf(approved).id })); ok(await confirm(order.id))
  },
  'The list shows what waits first, with the order as it is now': async () => {
    const [order, bought] = [await sale(2 * MILLION), await buy(3 * MILLION)]
    ok(await ask('sales_order', order.id)); ok(await ask('purchase_order', bought)); ok(await reprice(bought, 5 * MILLION, asClerk))
    const { items } = ok(await asManager.get('approvals/requests?pageSize=100')).body
    const firstDone = items.findIndex((row) => row.status !== 'waiting')
    expect(firstDone < 0 || items.slice(firstDone).every((row) => row.status !== 'waiting'), 'the waiting ones are not first')
    const [sold, purchased] = [items.find((row) => row.recordId === order.id), items.find((row) => row.recordId === bought)]
    expect(sold?.canDecide && sold.requestedBy === clerk.name && purchased?.party === `Approve ${tag}`, JSON.stringify([sold, purchased])); same(purchased.total, 5 * MILLION, 'total')
    const found = ok(await asManager.get(`approvals/requests?search=${purchased.number}&kind=purchase_order&status=waiting`)).body
    expect(found.items.length === 1 && found.items[0].id === purchased.id, JSON.stringify(found))
    for (const sort of ['number', 'requestedAt', 'total']) ok(await asManager.get(`approvals/requests?sortField=${sort}&sortDir=asc`))
    ok(await boss.remove(`purchasing/orders/${bought}`))
    expect(!ok(await asManager.get(`approvals/requests?search=${purchased.number}`)).body.items.length, 'a deleted order is still listed')
  },
  'Approvers hear about a request, and the person who asked hears the answer': async () => {
    const order = await sale(2 * MILLION); const asked = ok(await ask('sales_order', order.id)).body
    const told = (userId, type) => waitFor(async () => (await db.query('select title_variables, link_href from notifications where recipient_user_id = $1 and source_entity_id = $2 and type = $3', [userId, order.id, `approvals.request.${type}`])).rows[0])
    const request = await told(manager.userId, 'requested')
    expect(request?.link_href === `/backend/sales/orders/${order.id}`, `the manager got ${JSON.stringify(request)}`)
    ok(await decide(asked, 'approve', 2 * MILLION)); expect(await told(clerk.userId, 'approved'), 'the clerk heard nothing')
    expect(!(await db.query('select 1 from notifications where recipient_user_id = $1 and source_entity_id = $2 and type = $3', [clerk.userId, order.id, 'approvals.request.requested'])).rowCount, 'the clerk was asked to approve')
  },
  'Notes are not readable in the database': async () => {
    const order = await sale(2 * MILLION); ok(await decide(ok(await ask('sales_order', order.id, 'Secret note')).body, 'decline', 2 * MILLION, asManager, { reason: 'Secret reason' }))
    const { rows: [row] } = await db.query('select note, reason from approval_requests where record_id = $1', [order.id])
    expect(row.note && row.reason && !/Secret/.test(row.note + row.reason), JSON.stringify(row))
  },
  'Another company sees and changes nothing': async () => {
    if (!process.env.OTHER_EMAIL) return
    const other = on(await signIn(process.env.OTHER_EMAIL, process.env.OTHER_PASSWORD))
    const order = await sale(2 * MILLION); const asked = ok(await ask('sales_order', order.id)).body
    refused(await other.get(`approvals/status?kind=sales_order&recordId=${order.id}`), 404, '')
    refused(await decide(asked, 'approve', 2 * MILLION, other), 404, ''); refused(await other.remove(`approvals/requests/${asked.id}`), 404, '')
    expect(!ok(await other.get('approvals/requests?pageSize=100')).body.items.some((row) => row.id === asked.id), 'it is in their list')
    expect(ok(await other.get('approvals/rules')).body.id !== before.id, 'they share rules')
  },
  'With own approvals off, someone else has to approve': async () => {
    ok(await rules({ allowOwn: false }))
    const mine = await buy(2 * MILLION, asManager)
    expect(!(await status('purchase_order', mine, asManager)).canDecide, 'it offers to approve')
    refused(await asManager.put('approvals/requests', { kind: 'purchase_order', recordId: mine, amount: 2 * MILLION }), 422, 'second person')
    const asked = ok(await ask('purchase_order', mine, '', asManager)).body
    refused(await decide(asked, 'approve', 2 * MILLION, asManager), 422, 'second person')
    ok(await decide(asked, 'approve', 2 * MILLION, boss)); ok(await place(mine, asManager))
    refused(await reprice(mine, 3 * MILLION, asManager), 422, 'approval limit'); ok(await reprice(mine, 3 * MILLION, boss))
  },
  'Rules can be turned off and undone, and an old page can’t overwrite them': async () => {
    const start = ok(await boss.get('approvals/rules')).body
    const order = await sale(2 * MILLION); const off = ok(await rules({ salesLimit: '', purchaseLimit: null }))
    expect((await status('sales_order', order.id)).state === null, 'it still asks'); ok(await confirm(order.id))
    refused(await boss.put('approvals/rules', { salesLimit: '1', purchaseLimit: null, allowOwn: true }, { 'x-om-ext-optimistic-lock-expected-updated-at': start.updatedAt }), 409, '')
    await s.undo(off); same(ok(await boss.get('approvals/rules')).body.salesLimit, Number(start.salesLimit), 'limit after undo')
    for (const salesLimit of ['-1', 'abc', '1.23456']) refused(await rules({ salesLimit }), 400, '')
  },
}

await runCases(cases, {
  alone: ['With own approvals off, someone else has to approve', 'Rules can be turned off and undone, and an old page can’t overwrite them'],
  done: async () => { ok(await rules({ salesLimit: before.salesLimit, purchaseLimit: before.purchaseLimit, allowOwn: before.allowOwn })); await db.end() },
})
