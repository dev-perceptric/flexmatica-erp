// Checks invoices made from orders. Each case uses its own order, so they run side by side.
// Usage: node tests/clone/invoices.mjs   (needs the app running, and DATABASE_URL)
// Set OTHER_EMAIL and OTHER_PASSWORD to an admin of a second company to check that companies stay separate.
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { call, idOf, must, signIn, waitFor } from './lib.mjs'

const tag = Date.now().toString(36)
const me = await signIn('admin@acme.com')
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 4 })
const scope = { organizationId: me.organizationId, tenantId: me.tenantId }
const expect = (condition, message) => { if (!condition) throw new Error(message) }
const same = (found, wanted, label) => expect(Math.abs(Number(found) - wanted) < 0.005, `${label}: expected ${wanted}, got ${found}`)
const post = (url, data) => must(me, 'POST', url, data)
const get = (url) => must(me, 'GET', url)
const show = (response) => `${response.status} ${JSON.stringify(response.body).slice(0, 200)}`

const customer = idOf(await post('/api/customers/companies', { ...scope, displayName: `Corner Cafe ${tag}` }))
const address = { name: 'Billing', addressLine1: `12 Main St ${tag}`, city: 'Austin', region: 'TX', postalCode: '78701', country: 'US' }

async function order({ lines = [{ quantity: 12, price: 9.5 }], ...extra } = {}) {
  const body = await post('/api/sales/orders', {
    ...scope, currencyCode: 'USD', customerEntityId: customer, billingAddressSnapshot: address,
    lines: lines.map((line, index) => ({ kind: 'product', name: `Coffee ${index + 1}`, quantity: line.quantity, currencyCode: 'USD', unitPriceNet: line.price, unitPriceGross: line.price * (1 + (line.tax ?? 0) / 100), taxRate: line.tax ?? 0 })),
    ...extra,
  })
  return body.orderId ?? idOf(body)
}
const orderOf = async (id) => (await get(`/api/sales/orders?id=${id}`)).items[0]
const create = (orderId) => call(me, 'POST', '/api/invoicing/invoices', { orderId })
const made = async (orderId) => { const saved = await create(orderId); expect(saved.ok, `create -> ${show(saved)}`); return saved.body.id }
const read = (id) => get(`/api/invoicing/invoices/${id}`)
const change = (id, data) => call(me, 'PUT', `/api/invoicing/invoices/${id}`, data)
const pay = (orderId, amount, extra = {}) => call(me, 'POST', '/api/sales/payments', { ...scope, orderId, amount, capturedAmount: amount, currencyCode: 'USD', receivedAt: new Date().toISOString(), ...extra })
const undo = (response, who = me) => {
  const header = response.headers.get('x-om-operation')
  return must(who, 'POST', '/api/audit_logs/audit-logs/actions/undo', { undoToken: JSON.parse(decodeURIComponent(header.slice(header.indexOf(':') + 1))).undoToken })
}
async function owes(id, paid, due, status) {
  const { invoice } = await read(id)
  same(invoice.paid, paid, 'paid'); same(invoice.due, due, 'due')
  expect(invoice.status === status, `status: expected ${status}, got ${invoice.status}`)
}

const cases = {
  'An invoice copies the order': async () => {
    const id = await order({ lines: [{ quantity: 12, price: 9.5, tax: 10 }, { quantity: 3, price: 20 }] })
    const source = await orderOf(id)
    const { invoice, lines } = await read(await made(id))
    same(invoice.total, Number(source.grandTotalGrossAmount), 'total'); same(invoice.total, 185.4, 'total worked out by hand'); same(invoice.tax, 11.4, 'tax')
    expect(lines.length === 2 && Number(lines[0].quantity) === 12, `lines: ${JSON.stringify(lines).slice(0, 200)}`)
    expect(/^INV-/.test(invoice.number), `number ${invoice.number}`)
    expect(invoice.billTo.name === `Corner Cafe ${tag}`, `customer ${invoice.billTo.name}`)
    expect(invoice.billTo.address?.city === 'Austin', `address ${JSON.stringify(invoice.billTo.address)}`)
    expect(invoice.status === 'unpaid', `status ${invoice.status}`)
    expect(invoice.dueDate > invoice.issueDate, 'the due date is not after the issue date')
  },
  'Shipping and discounts add up to the total': async () => {
    const id = await order({ lines: [{ quantity: 10, price: 10 }] })
    for (const [kind, label, amount] of [['shipping', 'Delivery', 15], ['discount', 'Spring sale', 5]]) {
      await post('/api/sales/order-adjustments', { ...scope, orderId: id, scope: 'order', kind, label, amountNet: amount, amountGross: amount, currencyCode: 'USD' })
    }
    const { invoice, charges } = await read(await made(id))
    same(invoice.total, 110, 'total')
    same(charges.reduce((sum, row) => sum + Number(row.amount), invoice.linesTotal * 1) + Number(invoice.tax), 110, 'rows on the invoice')
    expect(charges.some((row) => row.label === 'Delivery') && charges.some((row) => row.label === 'Spring sale'), JSON.stringify(charges))
  },
  'Payments on the order change the balance': async () => {
    const id = await order()
    const invoice = await made(id)
    const half = await pay(id, 57); expect(half.ok, show(half))
    await owes(invoice, 57, 57, 'partly_paid')
    expect((await pay(id, 57)).ok, 'second payment'); await owes(invoice, 114, 0, 'paid')
    const removed = await call(me, 'DELETE', '/api/sales/payments', { ...scope, id: half.body.id, orderId: id })
    expect(removed.ok, `delete payment ${show(removed)}`); await owes(invoice, 57, 57, 'partly_paid')
    await undo(removed); await owes(invoice, 114, 0, 'paid')
  },
  'Editing or undoing a payment changes the balance': async () => {
    const id = await order()
    const invoice = await made(id)
    const first = await pay(id, 40)
    const edited = await call(me, 'PUT', '/api/sales/payments', { ...scope, id: first.body.id, orderId: id, amount: 100, capturedAmount: 100, currencyCode: 'USD' })
    expect(edited.ok, show(edited)); await owes(invoice, 100, 14, 'partly_paid')
    await undo(edited); await owes(invoice, 40, 74, 'partly_paid')
    await undo(first); await owes(invoice, 0, 114, 'unpaid')
  },
  'A refund raises the balance again': async () => {
    const id = await order()
    const invoice = await made(id)
    const saved = await pay(id, 114); await owes(invoice, 114, 0, 'paid')
    const refund = await call(me, 'PUT', '/api/sales/payments', { ...scope, id: saved.body.id, orderId: id, refundedAmount: 14 })
    expect(refund.ok, show(refund)); await owes(invoice, 100, 14, 'partly_paid')
  },
  'A payment made before the invoice counts': async () => {
    const id = await order()
    await pay(id, 114)
    await owes(await made(id), 114, 0, 'paid')
  },
  'Paying too much never shows a negative balance': async () => {
    const id = await order()
    const invoice = await made(id)
    await pay(id, 200); await owes(invoice, 114, 0, 'paid')
  },
  'Ten payments at the same moment all count': async () => {
    const id = await order()
    const invoice = await made(id)
    const saved = await Promise.all(Array.from({ length: 10 }, () => pay(id, 10)))
    expect(saved.every((one) => one.ok), saved.map(show).find((text) => !text.startsWith('201')))
    await waitFor(async () => Number((await read(invoice)).invoice.paid) === 100, 8000)
    await owes(invoice, 100, 14, 'partly_paid')
  },
  'Two invoices on one order share the payments': async () => {
    const id = await order()
    const manual = async (amount, date) => (await post('/api/sales/invoices', { ...scope, orderId: id, currencyCode: 'USD', issueDate: date, grandTotalNetAmount: amount, grandTotalGrossAmount: amount })).invoiceId
    const older = await manual(50, '2026-12-01'); const newer = await manual(64, '2026-12-10')
    await pay(id, 20, { allocations: [{ orderId: id, invoiceId: newer, amount: 20, currencyCode: 'USD' }] })
    await owes(older, 0, 50, 'unpaid'); await owes(newer, 20, 44, 'partly_paid')
    await pay(id, 60); await owes(older, 50, 0, 'paid'); await owes(newer, 30, 34, 'partly_paid')
  },
  'One order gets one active invoice, even with five clicks at once': async () => {
    const id = await order()
    const tries = await Promise.all(Array.from({ length: 5 }, () => create(id)))
    expect(tries.filter((one) => one.ok).length === 1, tries.map(show).join(' | '))
    expect(tries.filter((one) => !one.ok).every((one) => one.status === 422 && /INV-/.test(one.body.error)), tries.map(show).join(' | '))
  },
  'Canceling keeps the number and frees the order': async () => {
    const id = await order()
    await pay(id, 57)
    const first = await made(id)
    const canceled = await change(first, { cancel: true })
    expect(canceled.ok, show(canceled)); await owes(first, 0, 0, 'canceled')
    expect((await change(first, { note: 'late edit' })).status === 422, 'a canceled invoice could be edited')
    const second = await made(id)
    await owes(second, 57, 57, 'partly_paid'); await owes(first, 0, 0, 'canceled')
    expect((await read(first)).invoice.number !== (await read(second)).invoice.number, 'the number was used twice')
  },
  'Canceling can be undone': async () => {
    const id = await order()
    const invoice = await made(id)
    await pay(id, 57)
    await undo(await change(invoice, { cancel: true })); await owes(invoice, 57, 57, 'partly_paid')
  },
  'Undoing a cancel is refused once there is a newer invoice': async () => {
    const id = await order()
    const canceled = await change(await made(id), { cancel: true })
    await made(id)
    let refused = false
    try { await undo(canceled) } catch { refused = true }
    expect(refused, 'the order ended up with two active invoices')
  },
  'Creating can be undone': async () => {
    const id = await order()
    const saved = await create(id)
    await undo(saved)
    expect((await call(me, 'GET', `/api/invoicing/invoices/${saved.body.id}`)).status === 404, 'the invoice is still there')
    await made(id)
  },
  'Deleting an invoice frees its payments for the next one': async () => {
    const id = await order()
    const invoice = await made(id)
    await pay(id, 57)
    const removed = await call(me, 'DELETE', `/api/sales/invoices?id=${invoice}`, { ...scope, id: invoice })
    expect(removed.ok, show(removed))
    expect((await call(me, 'GET', `/api/invoicing/invoices/${invoice}`)).status === 404, 'the invoice is still there')
    await owes(await made(id), 57, 57, 'partly_paid')
  },
  'Undoing an older edit does not bring a canceled invoice back': async () => {
    const invoice = await made(await order())
    const colleague = await signIn('employee@acme.com')
    const edited = await call(colleague, 'PUT', `/api/invoicing/invoices/${invoice}`, { note: 'First note' }); expect(edited.ok, show(edited))
    await change(invoice, { cancel: true })
    try { await undo(edited, colleague) } catch { /* refused, which is right */ }
    expect((await read(invoice)).invoice.status === 'canceled', 'the invoice is active again')
  },
  'Redo cannot make a second active invoice': async () => {
    const id = await order()
    const first = await create(id)
    await undo(first)
    await made(id)
    const header = first.headers.get('x-om-operation')
    const redone = await call(me, 'POST', '/api/audit_logs/audit-logs/actions/redo', { logId: JSON.parse(decodeURIComponent(header.slice(header.indexOf(':') + 1))).id })
    expect(redone.status !== 404 && redone.status !== 403, `redo did not run: ${show(redone)}`)
    const active = (await get(`/api/invoicing/invoices?orderId=${id}`)).items.filter((row) => row.status !== 'canceled')
    expect(active.length === 1, `${active.length} active invoices`)
  },
  'An order edit can be undone after its invoice is canceled': async () => {
    const id = await order()
    await change(await made(id), { cancel: true })
    const [line] = (await get(`/api/sales/order-lines?orderId=${id}&pageSize=50`)).items
    const edited = await call(me, 'PUT', '/api/sales/order-lines', { ...scope, id: line.id, orderId: id, quantity: 5, currencyCode: 'USD' })
    expect(edited.ok, show(edited)); await undo(edited)
    same((await orderOf(id)).grandTotalGrossAmount, 114, 'order total')
  },
  'An invoice that lost its order is tied to it again, and blocks a second one': async () => {
    const id = await order()
    const invoice = await made(id)
    await db.query('update sales_invoices set order_id = null where id = $1', [invoice])
    expect((await create(id)).status === 422, 'the order was invoiced twice')
    await pay(id, 57); await owes(invoice, 57, 57, 'partly_paid')
  },
  'A refund counts against the invoice it was paid for': async () => {
    const id = await order()
    const older = await made(id)
    const { invoiceId: partial } = (await post('/api/sales/invoices', { ...scope, orderId: id, currencyCode: 'USD', issueDate: new Date(Date.now() + 864e5).toISOString(), grandTotalGrossAmount: 50, grandTotalNetAmount: 50, outstandingAmount: 50, lines: [{ kind: 'product', name: 'Extra', quantity: 1, currencyCode: 'USD', unitPriceNet: 50, unitPriceGross: 50, totalNetAmount: 50, totalGrossAmount: 50 }] }))
    await pay(id, 114)
    const tied = await pay(id, 50, { allocations: [{ orderId: id, invoiceId: partial, amount: 50, currencyCode: 'USD' }] }); expect(tied.ok, show(tied))
    await owes(older, 114, 0, 'paid'); await owes(partial, 50, 0, 'paid')
    const refund = await call(me, 'PUT', '/api/sales/payments', { ...scope, id: tied.body.id, orderId: id, refundedAmount: 50 })
    expect(refund.ok, show(refund)); await owes(older, 114, 0, 'paid'); await owes(partial, 0, 50, 'unpaid')
  },
  'The list says when the order changed or was canceled': async () => {
    const id = await order()
    const invoice = await made(id)
    const row = async () => (await get(`/api/invoicing/invoices?orderId=${id}`)).items.find((item) => item.id === invoice)
    expect(!(await row()).orderChange, 'a new invoice is marked as changed')
    await post('/api/sales/order-adjustments', { ...scope, orderId: id, scope: 'order', kind: 'discount', label: 'Late discount', amountNet: 5, amountGross: 5, currencyCode: 'USD' })
    expect((await row()).orderChange === 'lower', 'the lower total is not shown')
    const statuses = (await get('/api/sales/order-statuses?page=1&pageSize=50')).items
    await must(me, 'PUT', '/api/sales/orders', { id, statusEntryId: statuses.find((item) => /^cancell?ed$/.test(item.value)).id })
    expect((await row()).orderChange === 'canceled', 'the canceled order is not shown')
  },
  'A parent company sees and makes invoices for the companies under it': async () => {
    const child = idOf(await post('/api/directory/organizations', { tenantId: scope.tenantId, name: `Branch ${tag}`, parentId: scope.organizationId }))
    const inside = { cookie: `om_selected_org=${child}` }
    const body = await call(me, 'POST', '/api/sales/orders', { tenantId: scope.tenantId, organizationId: child, currencyCode: 'USD', lines: [{ kind: 'product', name: 'Coffee', quantity: 1, currencyCode: 'USD', unitPriceNet: 10, unitPriceGross: 10, taxRate: 0 }] }, inside)
    expect(body.ok, `order in the branch: ${show(body)}`)
    const id = body.body.orderId ?? idOf(body.body)
    const parent = { cookie: `om_selected_org=${scope.organizationId}` }
    const saved = await call(me, 'POST', '/api/invoicing/invoices', { orderId: id }, parent); expect(saved.ok, show(saved))
    const list = await call(me, 'GET', `/api/invoicing/invoices?orderId=${id}`, undefined, parent)
    expect(list.body.total === 1, `the parent sees ${list.body.total} invoices`)
    expect((await call(me, 'PUT', `/api/invoicing/invoices/${saved.body.id}`, { cancel: true }, parent)).ok, 'the parent cannot cancel it')
  },
  'Due date and note can be changed, and a past due date is overdue': async () => {
    const invoice = await made(await order())
    const saved = await change(invoice, { dueDate: '2026-01-31', note: 'Thank you <b>very</b> much' })
    expect(saved.ok, show(saved))
    const found = (await read(invoice)).invoice
    expect(found.status === 'overdue' && found.dueDate.startsWith('2026-01-31') && found.note === 'Thank you <b>very</b> much', JSON.stringify(found).slice(0, 300))
    const late = (await get('/api/invoicing/invoices?status=overdue&pageSize=100')).items
    expect(late.some((row) => row.id === invoice) && late.every((row) => row.status === 'overdue'), 'the overdue filter is wrong')
    expect((await change(invoice, { dueDate: 'soon' })).status === 400, 'a bad date was accepted')
  },
  'A stale screen cannot overwrite newer changes': async () => {
    const id = await made(await order())
    const seen = (await read(id)).invoice.updatedAt
    await new Promise((done) => setTimeout(done, 20))
    expect((await change(id, { note: 'first' })).ok, 'first edit')
    const stale = await call(me, 'PUT', `/api/invoicing/invoices/${id}`, { note: 'second' }, { 'x-om-ext-optimistic-lock-expected-updated-at': seen })
    expect(stale.status === 409, `expected 409, got ${show(stale)}`)
  },
  'Later changes to the order leave the invoice alone': async () => {
    const id = await order()
    const invoice = await made(id)
    const line = (await get(`/api/sales/order-lines?orderId=${id}&page=1&pageSize=5`)).items[0].id
    await must(me, 'PUT', '/api/sales/order-lines', { ...scope, id: line, orderId: id, quantity: 20, currencyCode: 'USD', unitPriceNet: 9.5, unitPriceGross: 9.5 })
    const found = await read(invoice)
    same(found.invoice.total, 114, 'invoice total'); expect(found.invoice.orderChange === 'higher', 'the page would not warn that the order changed')
  },
  'Orders that cannot be invoiced are refused': async () => {
    const statuses = (await get('/api/sales/order-statuses?page=1&pageSize=50')).items
    const id = await order()
    await must(me, 'PUT', '/api/sales/orders', { id, statusEntryId: statuses.find((item) => /^cancell?ed$/.test(item.value)).id })
    for (const [label, target, status] of [['canceled', id, 422], ['missing', randomUUID(), 404], ['not an id', 'abc', 400]]) {
      const response = await create(target)
      expect(response.status === status, `${label}: expected ${status}, got ${show(response)}`)
    }
  },
  'An order with an active invoice cannot be deleted': async () => {
    const id = await order()
    const invoice = await made(id)
    const refused = await call(me, 'DELETE', `/api/sales/orders?id=${id}`)
    expect(refused.status === 422 && /INV-/.test(JSON.stringify(refused.body)), show(refused))
    await change(invoice, { cancel: true })
    expect((await call(me, 'DELETE', `/api/sales/orders?id=${id}`)).ok, 'the order cannot be deleted after canceling')
    expect((await read(invoice)).invoice.status === 'canceled', 'the canceled invoice is gone')
  },
  'The list finds, filters, sorts and pages': async () => {
    const id = await order()
    const invoice = await made(id)
    const { number } = (await read(invoice)).invoice
    const [row] = (await get(`/api/invoicing/invoices?search=${encodeURIComponent(number)}`)).items
    expect(row?.id === invoice && row.customerName === `Corner Cafe ${tag}` && row.orderNumber, JSON.stringify(row))
    expect((await get(`/api/invoicing/invoices?orderId=${id}`)).total === 1, 'filter by order')
    expect((await get(`/api/invoicing/invoices?search=${encodeURIComponent('%')}`)).total === 0, 'a % sign matched everything')
    const page = await get('/api/invoicing/invoices?pageSize=2&sortField=total&sortDir=desc')
    expect(page.items.length === 2 && Number(page.items[0].total) >= Number(page.items[1].total) && page.totalPages >= 2, 'sort or paging')
    expect((await call(me, 'GET', '/api/invoicing/invoices?sortField=id;drop&pageSize=5')).status === 400, 'an unknown sort field was accepted')
  },
  'The customer name and address are encrypted in the database': async () => {
    const id = await order()
    const invoice = await made(id)
    const [saved] = (await db.query('select i.metadata::text as invoice, o.customer_snapshot::text as source from sales_invoices i join sales_orders o on o.id = i.order_id where i.id = $1', [invoice])).rows
    const hidden = (text) => !text.includes('Corner Cafe') && !text.includes('Main St')
    expect(hidden(saved.source), 'this database does not encrypt orders, so the check proves nothing')
    expect(hidden(saved.invoice), 'the invoice stores the customer in plain text')
  },
  'Settings appear on the invoice': async () => {
    const before = await get('/api/invoicing/settings')
    const mine = { businessName: `Roastery ${tag}`, address: '1 Mill Rd\nAustin', taxId: 'US-123', paymentTermsDays: 14, paymentInstructions: 'Pay by bank transfer' }
    try {
      await must(me, 'PUT', '/api/invoicing/settings', mine)
      const { invoice, seller } = await read(await made(await order()))
      expect(seller.businessName === mine.businessName && seller.paymentInstructions === mine.paymentInstructions, JSON.stringify(seller))
      expect(Math.round((new Date(invoice.dueDate) - new Date(invoice.issueDate)) / 864e5) === 14, `due ${invoice.dueDate} for ${invoice.issueDate}`)
      expect((await call(me, 'PUT', '/api/invoicing/settings', { ...mine, paymentTermsDays: -1 })).status === 400, 'negative terms were accepted')
    } finally { await must(me, 'PUT', '/api/invoicing/settings', before) }
  },
  'Signed-out visitors get nothing': async () => {
    const invoice = await made(await order())
    for (const [method, url, data] of [['GET', '/api/invoicing/invoices'], ['GET', `/api/invoicing/invoices/${invoice}`], ['PUT', `/api/invoicing/invoices/${invoice}`, { cancel: true }], ['GET', '/api/invoicing/settings']]) {
      const { status } = await call(null, method, url, data)
      expect(status === 401 || status === 403, `${method} ${url} -> ${status}`)
    }
  },
  'Balances add up to the order for every order here': async () => {
    const { rows } = await db.query(`select o.order_number, o.grand_total_gross_amount - o.paid_total_amount + o.refunded_total_amount as owed, sum(i.outstanding_amount) as due
      from sales_orders o join sales_invoices i on i.order_id = o.id and i.deleted_at is null
      where i.metadata->'invoicing' is not null and i.metadata->'invoicing'->>'canceledAt' is null and i.grand_total_gross_amount = o.grand_total_gross_amount
      and not exists (select 1 from sales_credit_memos c where c.invoice_id = i.id)
      group by o.id having abs(greatest(o.grand_total_gross_amount - o.paid_total_amount + o.refunded_total_amount, 0) - sum(i.outstanding_amount)) > 0.005`)
    expect(!rows.length, JSON.stringify(rows.slice(0, 3)))
  },
}

if (process.env.OTHER_EMAIL) {
  cases['Another company cannot see, change or invoice ours'] = async () => {
    const other = await signIn(process.env.OTHER_EMAIL, process.env.OTHER_PASSWORD)
    const id = await order()
    const invoice = await made(id)
    const free = await order()
    const tries = [['GET', `/api/invoicing/invoices/${invoice}`], ['PUT', `/api/invoicing/invoices/${invoice}`, { cancel: true }], ['POST', '/api/invoicing/invoices', { orderId: free }], ['POST', '/api/invoicing/invoices', { orderId: free, ...scope }]]
    for (const [method, url, data] of tries) {
      const response = await call(other, method, url, data)
      expect([400, 403, 404].includes(response.status), `${method} ${url} -> ${show(response)}`)
    }
    const list = await must(other, 'GET', `/api/invoicing/invoices?orderId=${id}`)
    expect(list.total === 0, 'the other company sees our invoice'); await owes(invoice, 0, 114, 'unpaid')
    expect(!JSON.stringify(await must(other, 'GET', '/api/invoicing/settings')).includes('Roastery'), 'the other company sees our settings')
  }
}

const names = Object.keys(cases)
const alone = ['Settings appear on the invoice', 'Balances add up to the order for every order here']
const results = {}
const run = async (name) => { try { await cases[name](); results[name] = null } catch (error) { results[name] = error.message } }
const queue = names.filter((name) => !alone.includes(name))
await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) await run(queue.shift()) }))
for (const name of alone) await run(name)
names.forEach((name) => console.log(`${results[name] === null ? 'pass' : 'FAIL'}  ${name}${results[name] === null ? '' : `\n      ${results[name]}`}`))
const failed = names.filter((name) => results[name] !== null).length
console.log(`\n${names.length - failed} of ${names.length} passed`)
await db.end()
process.exit(failed ? 1 : 0)
