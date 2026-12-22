// Checks credit notes, refunds, emailing and the customer's link. Each case uses its own order.
// Usage: node tests/clone/credit-notes.mjs   (needs the app running with OM_TEST_MODE=true, and DATABASE_URL)
// Set OTHER_EMAIL and OTHER_PASSWORD to an admin of a second company to check that companies stay separate.
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import pg from 'pg'
import { call, idOf, must, signIn } from './lib.mjs'
import { expect, ok, operationOf, runCases, same, shop, show, tag } from './shop.mjs'

const me = await signIn('admin@acme.com')
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 4 })
const s = shop(me)
const { scope, post, get } = s
const customer = idOf(await post('/api/customers/companies', { ...scope, displayName: `Garden Bistro ${tag}` }))

async function order(lines = [{ quantity: 12, price: 9.5 }]) {
  const body = await post('/api/sales/orders', {
    ...scope, currencyCode: 'USD', customerEntityId: customer,
    lines: lines.map((line, index) => ({ kind: 'product', name: `Coffee ${index + 1}`, quantity: line.quantity, currencyCode: 'USD', unitPriceNet: line.price, unitPriceGross: line.price * (1 + (line.tax ?? 0) / 100), taxRate: line.tax ?? 0 })),
  })
  return body.orderId ?? idOf(body)
}
const linesOf = async (orderId) => (await get(`/api/sales/order-lines?orderId=${orderId}&pageSize=50`)).items
const invoiceFor = async (orderId) => ok(await call(me, 'POST', '/api/invoicing/invoices', { orderId })).body.id
const read = (id) => get(`/api/invoicing/invoices/${id}`)
const change = (id, data) => call(me, 'PUT', `/api/invoicing/invoices/${id}`, data)
const discount = (orderId, amount) => post('/api/sales/order-adjustments', { ...scope, orderId, scope: 'order', kind: 'discount', label: 'Late discount', amountNet: amount, amountGross: amount, currencyCode: 'USD' })
const credit = (invoiceId, extra = {}) => call(me, 'POST', '/api/invoicing/credit-notes', { invoiceId, ...extra })
const cancelNote = (id) => call(me, 'PUT', `/api/invoicing/credit-notes/${id}`, { cancel: true })
const redo = (response) => call(me, 'POST', '/api/audit_logs/audit-logs/actions/redo', { logId: operationOf(response).id })

async function owes(id, { credited, paid = 0, due, status }) {
  const { invoice } = await read(id)
  same(invoice.credited, credited, 'credited'); same(invoice.paid, paid, 'paid'); same(invoice.due, due, 'due')
  expect(invoice.status === status, `status: expected ${status}, got ${invoice.status}`)
  return invoice
}
/** An order of 114 with an invoice, later lowered by `amount`. */
async function lowered(amount) {
  const orderId = await order()
  const invoiceId = await invoiceFor(orderId)
  await discount(orderId, amount)
  return { orderId, invoiceId }
}
const mails = () => {
  const path = process.env.OM_TEST_EMAIL_CAPTURE_PATH ?? join(tmpdir(), 'open-mercato-email-capture.jsonl')
  return existsSync(path) ? readFileSync(path, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : []
}

const cases = {
  'A credit note takes off exactly what the order dropped by': async () => {
    const { invoiceId } = await lowered(14)
    same((await read(invoiceId)).invoice.creditable, 14, 'offered amount')
    const saved = ok(await credit(invoiceId, { note: 'Sorry about the delay' }))
    const invoice = await owes(invoiceId, { credited: 14, due: 100, status: 'unpaid' })
    expect(!invoice.orderChange && !invoice.creditable, `still offers a credit note: ${JSON.stringify(invoice)}`)
    const { creditNote, lines } = await get(`/api/invoicing/credit-notes/${saved.body.id}`)
    same(creditNote.total, 14, 'credit note total'); same(lines.reduce((sum, line) => sum + Number(line.amount), 0) + Number(creditNote.tax), 14, 'lines')
    expect(/^CM|^CN|^CR/i.test(creditNote.number) && creditNote.note === 'Sorry about the delay' && creditNote.billTo.name === `Garden Bistro ${tag}` && creditNote.invoiceId === invoiceId, JSON.stringify(creditNote).slice(0, 300))
    expect((await read(invoiceId)).creditNotes.length === 1, 'the invoice does not list it')
  },
  'A return is credited with the returned item and its tax': async () => {
    const orderId = await order([{ quantity: 10, price: 20, tax: 10 }, { quantity: 1, price: 50 }])
    const invoiceId = await invoiceFor(orderId)
    const line = (await linesOf(orderId)).find((entry) => Number(entry.quantity) === 10)
    ok(await call(me, 'POST', '/api/sales/shipments', { ...scope, orderId, shipmentNumber: `S-${randomUUID().slice(0, 8)}`, items: [{ orderLineId: line.id, quantity: 10 }] }))
    ok(await s.sendBack({ id: orderId, line: line.id }, 3))
    same((await read(invoiceId)).invoice.creditable, 66, 'offered amount')
    const { creditNote, lines } = await get(`/api/invoicing/credit-notes/${ok(await credit(invoiceId)).body.id}`)
    expect(lines.length === 1 && lines[0].name === 'Coffee 1' && Number(lines[0].quantity) === 3, JSON.stringify(lines))
    same(creditNote.total, 66, 'total'); same(creditNote.tax, 6, 'tax'); same(creditNote.linesTotal, 60, 'subtotal')
    await owes(invoiceId, { credited: 66, due: 204, status: 'unpaid' })
  },
  'A second drop gets a second credit note': async () => {
    const { orderId, invoiceId } = await lowered(10)
    ok(await credit(invoiceId)); await discount(orderId, 4)
    same((await read(invoiceId)).invoice.creditable, 4, 'second amount'); ok(await credit(invoiceId))
    await owes(invoiceId, { credited: 14, due: 100, status: 'unpaid' })
  },
  'Nothing to credit is refused': async () => {
    const invoiceId = await invoiceFor(await order())
    expect((await credit(invoiceId)).status === 422, 'a credit note without a reason was made')
    expect((await credit(randomUUID())).status === 404, 'a missing invoice was credited')
    expect((await credit('abc')).status === 400, 'a bad id was accepted')
  },
  'Five clicks at once make one credit note': async () => {
    const { invoiceId } = await lowered(14)
    const tries = await Promise.all(Array.from({ length: 5 }, () => credit(invoiceId)))
    expect(tries.filter((one) => one.ok).length === 1 && tries.filter((one) => !one.ok).every((one) => one.status === 422), tries.map(show).join(' | '))
    await owes(invoiceId, { credited: 14, due: 100, status: 'unpaid' })
  },
  'Canceling a credit note puts the balance back, and undo takes it off again': async () => {
    const { orderId, invoiceId } = await lowered(14)
    const id = ok(await credit(invoiceId)).body.id
    await s.pay(orderId, 40); await owes(invoiceId, { credited: 14, paid: 40, due: 60, status: 'partly_paid' })
    const canceled = ok(await cancelNote(id))
    await owes(invoiceId, { credited: 0, paid: 40, due: 74, status: 'partly_paid' })
    expect((await cancelNote(id)).status === 422, 'canceled twice')
    await s.undo(canceled); await owes(invoiceId, { credited: 14, paid: 40, due: 60, status: 'partly_paid' })
  },
  'Making a credit note can be undone and redone once': async () => {
    const { invoiceId } = await lowered(14)
    const saved = ok(await credit(invoiceId))
    await s.undo(saved); await owes(invoiceId, { credited: 0, due: 114, status: 'unpaid' })
    ok(await credit(invoiceId))
    const again = await redo(saved)
    expect(again.status !== 404 && again.status !== 403, `redo did not run: ${show(again)}`)
    await owes(invoiceId, { credited: 14, due: 100, status: 'unpaid' })
  },
  'Undoing a cancel is refused when the amount was credited again': async () => {
    const { invoiceId } = await lowered(14)
    const canceled = ok(await cancelNote(ok(await credit(invoiceId)).body.id))
    ok(await credit(invoiceId))
    const undone = await s.undo(canceled).then(() => 'went through', (error) => error.message)
    expect(/422|409/.test(undone), `undo ${undone}`)
    await owes(invoiceId, { credited: 14, due: 100, status: 'unpaid' })
  },
  'A fully credited invoice shows as credited and owes nothing': async () => {
    const { invoiceId } = await lowered(114)
    ok(await credit(invoiceId)); await owes(invoiceId, { credited: 114, due: 0, status: 'credited' })
    expect((await get('/api/invoicing/invoices?status=overdue&pageSize=100')).items.every((row) => row.id !== invoiceId), 'it is in the overdue list')
  },
  'An invoice with a credit note cannot be canceled, deleted or undone first': async () => {
    const orderId = await order()
    const made = ok(await call(me, 'POST', '/api/invoicing/invoices', { orderId }))
    const invoiceId = made.body.id
    await discount(orderId, 14)
    const note = ok(await credit(invoiceId)).body.id
    const refused = await change(invoiceId, { cancel: true })
    expect(refused.status === 422 && /credit note/i.test(refused.body.error), show(refused))
    expect(!(await call(me, 'DELETE', `/api/sales/invoices?id=${invoiceId}`, { ...scope, id: invoiceId })).ok, 'it was deleted')
    expect(await s.undo(made).then(() => false, () => true), 'creating it was undone')
    ok(await cancelNote(note)); ok(await change(invoiceId, { cancel: true }))
  },
  'Credit notes made in another way cannot take off too much': async () => {
    const { orderId, invoiceId } = await lowered(14)
    const body = (amount) => ({ ...scope, orderId, invoiceId, currencyCode: 'USD', subtotalNetAmount: amount, subtotalGrossAmount: amount, grandTotalNetAmount: amount, grandTotalGrossAmount: amount, lines: [{ kind: 'product', name: 'X', quantity: 1, currencyCode: 'USD', unitPriceNet: amount, unitPriceGross: amount, totalNetAmount: amount, totalGrossAmount: amount }] })
    const refused = await call(me, 'POST', '/api/sales/credit-memos', body(200))
    expect(!refused.ok && refused.status < 500, show(refused))
    await owes(invoiceId, { credited: 0, due: 114, status: 'unpaid' })
  },
  'A paid order that drops asks for a refund, once': async () => {
    const orderId = await order()
    const invoiceId = await invoiceFor(orderId)
    ok(await s.pay(orderId, 60)); ok(await s.pay(orderId, 54)); await discount(orderId, 70); ok(await credit(invoiceId))
    same((await read(invoiceId)).invoice.refundDue, 70, 'refund due')
    const refund = (amount) => call(me, 'POST', `/api/invoicing/invoices/${invoiceId}/refund`, { amount })
    expect((await refund('70.01')).status === 422, 'too much was refunded'); expect((await refund('-5')).status === 400, 'a negative refund was accepted')
    const twice = await Promise.all([refund('70'), refund('70')])
    expect(twice.filter((one) => one.ok).length === 1, twice.map(show).join(' | '))
    expect(!(await read(invoiceId)).invoice.refundDue, 'it still asks for a refund')
    await owes(invoiceId, { credited: 70, paid: 44, due: 0, status: 'paid' })
    const { rows } = await db.query('select sum(refunded_amount)::float as back from sales_payments where order_id = $1', [orderId])
    same(rows[0].back, 70, 'refunded on the payments')
  },
  'The list finds credit notes by number and by invoice': async () => {
    const { invoiceId } = await lowered(14)
    const { creditNote } = await get(`/api/invoicing/credit-notes/${ok(await credit(invoiceId)).body.id}`)
    const invoiceNumber = (await read(invoiceId)).invoice.number
    for (const search of [creditNote.number, invoiceNumber]) {
      const { items } = await get(`/api/invoicing/credit-notes?search=${encodeURIComponent(search)}`)
      expect(items.length === 1 && items[0].id === creditNote.id && items[0].customerName === `Garden Bistro ${tag}`, `${search}: ${JSON.stringify(items).slice(0, 200)}`)
    }
    expect((await get(`/api/invoicing/credit-notes?search=${encodeURIComponent('%')}`)).total === 0, 'a % sign matched everything')
  },
  'The customer link shows the invoice and nothing internal': async () => {
    const { invoiceId } = await lowered(14)
    ok(await credit(invoiceId))
    const { sharePath, invoice } = await read(invoiceId)
    const [, , id, signature] = sharePath.split('/')
    const seen = await call(null, 'GET', `/api/invoicing/shared/${id}/${signature}`)
    expect(seen.ok && seen.body.invoice.number === invoice.number, show(seen)); same(seen.body.invoice.due, 100, 'due')
    const keys = JSON.stringify(seen.body)
    for (const secret of ['creditable', 'refundDue', 'updatedAt', 'sentAt', 'organizationId', 'tenantId', 'sharePath', 'creditNotes']) expect(!keys.includes(`"${secret}"`), `it shows ${secret}`)
    expect((await fetch(`${process.env.BASE_URL || 'http://localhost:3000'}${sharePath}`)).ok, 'the page does not open')
  },
  'A wrong link shows nothing': async () => {
    const one = (await read(await invoiceFor(await order()))).sharePath.split('/')
    const two = (await read(await invoiceFor(await order()))).sharePath.split('/')
    const flipped = one[3].slice(0, -1) + (one[3].endsWith('0') ? '1' : '0')
    for (const [id, signature] of [[one[2], two[3]], [one[2], flipped], [one[2], 'x'], [randomUUID(), one[3]], ['abc', one[3]]]) {
      const seen = await call(null, 'GET', `/api/invoicing/shared/${id}/${encodeURIComponent(signature)}`)
      expect(seen.status === 404 && !JSON.stringify(seen.body).includes('INV-'), `${id}/${signature} -> ${show(seen)}`)
    }
  },
  'Sending an invoice emails the link and saves the date': async () => {
    const invoiceId = await invoiceFor(await order())
    const { sharePath, invoice } = await read(invoiceId)
    const to = `buyer-${tag}@example.com`
    ok(await call(me, 'POST', `/api/invoicing/invoices/${invoiceId}/send`, { to, message: 'Thanks <b>again</b>' }))
    const mail = mails().find((entry) => JSON.stringify(entry).includes(to))
    const text = JSON.stringify(mail ?? {})
    expect(text.includes(sharePath) && text.includes(invoice.number), `mail: ${text.slice(0, 400)}`)
    expect(text.includes('Thanks <b>again</b>'), 'the message is not shown exactly as typed')
    expect((await read(invoiceId)).invoice.sentAt, 'the date is not saved')
    expect((await call(me, 'POST', `/api/invoicing/invoices/${invoiceId}/send`, { to: 'nobody' })).status === 400, 'a bad address was accepted')
    ok(await change(invoiceId, { cancel: true }))
    expect((await call(me, 'POST', `/api/invoicing/invoices/${invoiceId}/send`, { to })).status === 422, 'a canceled invoice was sent')
  },
  'Only people with the settings permission can see bank details': async () => {
    const employee = await signIn('employee@acme.com')
    for (const [method, data] of [['GET'], ['PUT', { businessName: 'Mine', paymentTermsDays: 1 }]]) {
      expect((await call(employee, method, '/api/invoicing/settings', data)).status === 403, `an employee can ${method} the settings`)
    }
    expect((await call(employee, 'GET', '/api/invoicing/invoices')).ok, 'an employee cannot see invoices')
  },
  'Signed-out visitors get nothing': async () => {
    const { invoiceId } = await lowered(14)
    const id = ok(await credit(invoiceId)).body.id
    for (const [method, url, data] of [['GET', '/api/invoicing/credit-notes'], ['GET', `/api/invoicing/credit-notes/${id}`], ['PUT', `/api/invoicing/credit-notes/${id}`, { cancel: true }], ['POST', '/api/invoicing/credit-notes', { invoiceId }], ['POST', `/api/invoicing/invoices/${invoiceId}/refund`, { amount: '1' }], ['POST', `/api/invoicing/invoices/${invoiceId}/send`, { to: 'a@example.com' }]]) {
      const { status } = await call(null, method, url, data)
      expect(status === 401 || status === 403, `${method} ${url} -> ${status}`)
    }
  },
}

if (process.env.OTHER_EMAIL) {
  cases['Another company cannot see, make or cancel ours'] = async () => {
    const other = await signIn(process.env.OTHER_EMAIL, process.env.OTHER_PASSWORD)
    const { invoiceId } = await lowered(14)
    const open = await lowered(5)
    const id = ok(await credit(invoiceId)).body.id
    for (const [method, url, data] of [['GET', `/api/invoicing/credit-notes/${id}`], ['PUT', `/api/invoicing/credit-notes/${id}`, { cancel: true }], ['POST', '/api/invoicing/credit-notes', { invoiceId: open.invoiceId }], ['POST', `/api/invoicing/invoices/${invoiceId}/refund`, { amount: '1' }], ['POST', `/api/invoicing/invoices/${invoiceId}/send`, { to: 'a@example.com' }]]) {
      const response = await call(other, method, url, data)
      expect([400, 403, 404].includes(response.status), `${method} ${url} -> ${show(response)}`)
    }
    expect((await must(other, 'GET', `/api/invoicing/credit-notes?invoiceId=${invoiceId}`)).total === 0, 'it is in their list')
  }
}

await runCases(cases, { done: () => db.end() })
