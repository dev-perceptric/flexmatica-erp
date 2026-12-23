// Checks what the setup guide reads and saves.
// Usage: NEW_EMAIL=… NEW_PASSWORD=… node tests/clone/setup.mjs   (an admin of a company with nothing in it)
import { randomUUID } from 'node:crypto'
import { call, idOf, signIn, waitFor } from './lib.mjs'
import { expect, ok, runCases, shop, show, tag } from './shop.mjs'

const [me, worker, fresh] = await Promise.all([signIn('admin@acme.com'), signIn('employee@acme.com'), signIn(process.env.NEW_EMAIL, process.env.NEW_PASSWORD)])
const SETUP = '/api/flexmatica/setup'; const GUIDE = `${SETUP}/guide`
const refused = (response, status) => expect(response.status === status, `wanted ${status}, got ${show(response)}`)
const guide = async (session) => ok(await call(session, 'GET', GUIDE)).body
const s = shop(me); const item = await s.product('Guide', { onHand: 4 }); const order = await s.order(item, 2)
const list = async (path) => ok(await call(fresh, 'GET', `${path}?page=1&pageSize=100`)).body.items

await runCases({
  async 'only people who may set up the company see the guide'() {
    refused(await call(null, 'GET', GUIDE), 401); refused(await call(worker, 'GET', GUIDE), 403); refused(await call(worker, 'PUT', SETUP, { orderId: null }), 403)
  },
  async 'a new company gets the standard lists once, also when two people ask at the same moment'() {
    const answers = await Promise.all([1, 2, 3].map(() => call(fresh, 'PUT', SETUP, { prepare: true }))); answers.forEach(ok)
    for (const [path, wanted] of [['/api/sales/order-statuses', 'confirmed'], ['/api/sales/shipment-statuses', 'shipped']]) {
      const values = (await list(path)).map(({ value }) => value); expect(values.includes(wanted), `${path} has no ${wanted}`); expect(new Set(values).size === values.length, `${path} has doubles`)
    }
    for (const path of ['/api/sales/tax-rates', '/api/catalog/price-kinds', '/api/currencies/currencies']) { const codes = (await list(path)).filter((row) => (row.organizationId ?? row.organization_id ?? fresh.organizationId) === fresh.organizationId).map(({ code }) => code); expect(codes.length > 0 && new Set(codes).size === codes.length, `${path}: ${codes}`) }
    const found = await guide(fresh); expect(found.isPrepared && found.currencies.base, 'it is not ready')
  },
  async 'a new company sees nothing of another one'() {
    const found = await guide(fresh); expect(found.products.length + found.customers.length === 0, JSON.stringify(found).slice(0, 300)); expect(found.scope.organizationId === fresh.organizationId, 'the wrong company')
    ok(await call(fresh, 'PUT', SETUP, { orderId: order.id })); expect((await guide(fresh)).sale === null, 'the order of another company shows'); ok(await call(fresh, 'PUT', SETUP, { orderId: null }))
  },
  async 'the guide follows a sale from the order to the payment'() {
    ok(await call(me, 'PUT', SETUP, { orderId: order.id }))
    let { sale } = await guide(me); expect(sale.orderId === order.id && !sale.isShipped && !sale.invoice && !sale.isPaid && Number(sale.lines[0].onHand) === 4, JSON.stringify(sale))
    ok(await s.ship(order, 2, { statusEntryId: await s.statusId('shipment', 'shipped'), shippedAt: new Date().toISOString() })); await s.settles(item, 2, 0, 'after shipping')
    ok(await call(me, 'POST', '/api/invoicing/invoices', { orderId: order.id, today: new Date().toISOString().slice(0, 10) })); ok(await s.pay(order.id, 10));
    ({ sale } = await guide(me)); expect(sale.isShipped && sale.invoice?.number && sale.isPaid && Number(sale.due) === 0 && Number(sale.lines[0].onHand) === 2, JSON.stringify(sale))
    ok(await call(me, 'PUT', SETUP, { orderId: null })); expect((await guide(me)).sale === null, 'it is still there')
  },
  async 'a company that is added later gets the standard lists by itself'() {
    const id = idOf(ok(await call(fresh, 'POST', '/api/directory/organizations', { tenantId: fresh.tenantId, name: `Second shop ${tag}` })).body)
    const there = { cookie: `om_selected_org=${id}; om_selected_tenant=${fresh.tenantId}` }
    const found = await waitFor(async () => { const response = await call(fresh, 'GET', GUIDE, undefined, there); return response.ok && response.body.scope.organizationId === id && response.body.isPrepared && response.body.currencies.base }, 30_000)
    expect(found, 'it has no order statuses or currency')
  },
  async 'wrong values are refused'() {
    for (const body of [{ orderId: 'x' }, { other: 1 }, { prepare: false }]) refused(await call(me, 'PUT', SETUP, body), 400)
    ok(await call(me, 'PUT', SETUP, { orderId: randomUUID() })); expect((await guide(me)).sale === null, 'an order that does not exist shows'); ok(await call(me, 'PUT', SETUP, { orderId: null }))
  },
}, { alone: ['wrong values are refused'] })
