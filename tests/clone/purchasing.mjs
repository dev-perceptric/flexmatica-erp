// Checks buying: suppliers, purchase orders, receiving into stock, average cost, supplier bills and payments.
// Usage: node tests/clone/purchasing.mjs   (needs the app running with its queue workers, and DATABASE_URL)
// Set OTHER_EMAIL and OTHER_PASSWORD to an admin of a second company to check that companies stay separate.
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { call, signIn } from './lib.mjs'
import { expect, ok, operationOf, runCases, same, shop, show, tag } from './shop.mjs'

const me = await signIn('admin@acme.com')
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 4 })
const s = shop(me)
const api = (session = me) => {
  const at = (method) => (path, body, headers) => call(session, method, `/api/purchasing/${path}`, body, headers)
  return { get: at('GET'), post: at('POST'), put: at('PUT'), remove: at('DELETE') }
}
const { get, post, put, remove } = api()
const day = (shift = 0) => new Date(Date.now() + shift * 86_400_000).toISOString().slice(0, 10)

const supplier = async (name, extra = {}) => ok(await post('suppliers', { name: `${name} ${tag}`, ...extra })).body.id
const lineOf = (item, quantity, unitCost, extra = {}) => ({ variantId: item.variant, quantity, unitCost, ...extra })
const view = async (id) => ok(await get(`orders/${id}`)).body
const step = (id, name) => post(`orders/${id}/status`, { step: name })
async function placed(supplierId, lines, extra = {}) {
  const { id } = ok(await post('orders', { supplierId, lines, ...extra })).body
  ok(await step(id, 'place'))
  return (await view(id)).order
}
const receive = (order, item, quantities, extra = {}) => post('receipts', {
  orderId: order.id, warehouseId: item.warehouse, locationId: item.shelves[0],
  lines: quantities.map((quantity, index) => ({ orderLineId: order.lines[index].id, quantity })), ...extra,
})
const cost = async (item) => ok(await get(`costs/${item.variant}`)).body
const asBody = ({ supplierId, currencyCode, exchangeRate, expectedOn, shipping, note, lines }, changes = {}) => ({
  supplierId, currencyCode, exchangeRate, expectedOn, shipping, note,
  lines: lines.map(({ id, variantId, name, quantity, unitCost, taxRate }) => ({ id, variantId, name, quantity, unitCost, taxRate })), ...changes,
})
const refused = (response, status, words) => expect(response.status === status && JSON.stringify(response.body).toLowerCase().includes(words.toLowerCase()), `wanted ${status} "${words}", got ${show(response)}`)

const cases = {
  'The product cost list shows stock, average cost and value, and can show only products without a cost': async () => {
    const [known, unknown] = [await s.product('Costknown'), await s.product('Costnone', { onHand: 4 })]
    const order = await placed(await supplier('Costs'), [lineOf(known, 10, 2.5)])
    ok(await receive(order, known, [8]))
    const list = async (query) => ok(await get(`costs?pageSize=100&${query}`)).body
    const all = await list(`search=${encodeURIComponent(`${tag}`)}`)
    const row = all.items.find((entry) => entry.id === known.variant)
    same(row.onHand, 8, 'stock'); same(row.average, 2.5, 'average'); same(row.value, 20, 'value')
    expect(all.currency, 'no currency')
    const missing = (await list(`missing=true&search=${tag}`)).items.map((entry) => entry.id)
    expect(missing.includes(unknown.variant) && !missing.includes(known.variant), 'the missing filter is wrong')
    ok(await post(`costs/${unknown.variant}`, { unitCost: 3 }))
    expect(!(await list(`missing=true&search=${tag}`)).items.some((entry) => entry.id === unknown.variant), 'it still says no cost')
    for (const sort of ['name', 'onHand', 'average', 'value']) ok(await get(`costs?sortField=${sort}&sortDir=desc`))
  },
  'A supplier keeps everything typed in, and private details are not readable in the database': async () => {
    const id = await supplier('Full', { contactName: 'Maya Lind', email: 'maya@example.com', phone: '555', address: '1 Dock St', taxId: 'TX-1', paymentDetails: 'IBAN 123', notes: 'Closed on Mondays', currencyCode: 'usd', paymentTermsDays: 14 })
    const { body } = ok(await get(`suppliers/${id}`))
    expect(body.contactName === 'Maya Lind' && body.paymentDetails === 'IBAN 123' && body.currencyCode === 'USD' && body.paymentTermsDays === 14, JSON.stringify(body))
    const { rows: [row] } = await db.query('select * from purchasing_suppliers where id = $1', [id])
    for (const field of ['contact_name', 'email', 'phone', 'address', 'tax_id', 'payment_details', 'notes']) expect(!/Maya|maya|555|Dock|TX-1|IBAN|Monday/.test(row[field]), `${field} is readable: ${row[field]}`)
    const found = ok(await get(`suppliers?search=${encodeURIComponent(`full ${tag}`)}`)).body
    expect(found.items.length === 1 && found.items[0].email === 'maya@example.com', JSON.stringify(found))
  },
  'A supplier can be changed, turned off, deleted and brought back': async () => {
    const id = await supplier('Change')
    const { body: before } = await get(`suppliers/${id}`)
    const changed = ok(await put(`suppliers/${id}`, { name: `Changed ${tag}`, isActive: false }))
    expect((await get(`suppliers/${id}`)).body.isActive === false, 'still active')
    refused(await post('orders', { supplierId: id, lines: [{ name: 'Rent', quantity: 1, unitCost: 1 }] }), 422, 'is inactive')
    refused(await put(`suppliers/${id}`, { name: 'Old page' }, { 'x-om-ext-optimistic-lock-expected-updated-at': before.updatedAt }), 409, '')
    await s.undo(changed)
    expect((await get(`suppliers/${id}`)).body.isActive === true, 'undo did not turn it on')
    const deleted = ok(await remove(`suppliers/${id}`)); refused(await get(`suppliers/${id}`), 404, 'no longer')
    await s.undo(deleted); ok(await get(`suppliers/${id}`))
  },
  'A purchase order adds up and gets a number': async () => {
    const [a, b] = await Promise.all([s.product('p-sum-a'), s.product('p-sum-b')])
    const id = ok(await post('orders', { supplierId: await supplier('Sums'), shipping: '12.50', expectedOn: day(5), note: 'Back door', lines: [lineOf(a, 10, '4.25', { taxRate: 10 }), lineOf(b, '2.5', 8), { name: 'Pallet fee', quantity: 1, unitCost: 5 }] })).body.id
    const { order } = await view(id)
    same(order.subtotal, 67.5, 'subtotal'); same(order.tax, 4.25, 'tax'); same(order.total, 84.25, 'total')
    expect(/^PO-\d{5}$/.test(order.number) && order.status === 'draft' && order.lines[0].sku === `p-sum-a-${tag}-1` && order.note === 'Back door' && order.expectedOn === day(5), JSON.stringify(order))
  },
  'Ten orders at once get ten numbers': async () => {
    const supplierId = await supplier('Numbers')
    const made = await Promise.all(Array.from({ length: 10 }, () => post('orders', { supplierId, lines: [{ name: 'Tape', quantity: 1, unitCost: 1 }] })))
    const numbers = await Promise.all(made.map(async (one) => (await view(ok(one).body.id)).order.number))
    expect(new Set(numbers).size === 10, numbers.join(' '))
  },
  'Goods come in part by part': async () => {
    const item = await s.product('p-parts')
    const order = await placed(await supplier('Parts'), [lineOf(item, 10, 4)])
    ok(await receive(order, item, [4])); await s.settles(item, 4, 0, 'after the first part')
    expect((await view(order.id)).order.status === 'partly_received', 'not part received')
    refused(await receive(order, item, [7]), 422, '6 remain to be received')
    ok(await receive(order, item, [6])); await s.settles(item, 10, 0, 'after the rest')
    const { order: full, receipts } = await view(order.id)
    expect(full.status === 'received' && receipts.length === 2 && /^RCV-\d{5}$/.test(receipts[0].number) && receipts[0].place.includes('p-parts'), JSON.stringify(receipts))
    refused(await receive(order, item, [1]), 422, 'nothing left to receive')
    same((await cost(item)).average, 4, 'average')
  },
  'Shipping is shared once when the order grows after a first delivery': async () => {
    const item = await s.product('p-share')
    const order = await placed(await supplier('Share'), [lineOf(item, 10, 4)], { shipping: 10 })
    ok(await receive(order, item, [5])); same((await cost(item)).average, 5, 'after the first delivery')
    const { order: now } = await view(order.id); const [line] = asBody(now).lines
    ok(await put(`orders/${order.id}`, asBody(now, { lines: [{ ...line, quantity: 15 }] }))); ok(await receive(order, item, [10]))
    // 15 pieces at 4 with 10 of shipping
    same((await cost(item)).average, 70 / 15, 'after the rest')
  },
  'Undo can’t bring back a receipt or bill that no longer fits': async () => {
    const item = await s.product('p-refit'); const supplierId = await supplier('Refit')
    const order = await placed(supplierId, [lineOf(item, 10, 4)])
    const refusedUndo = async (response) => { const tried = await s.undo(response).then(() => 'done', (error) => error.message); expect(/ 4\d\d /.test(tried), `undo went through: ${tried}`) }
    const first = ok(await receive(order, item, [10])).body.id; const canceled = ok(await remove(`receipts/${first}`)); await s.settles(item, 0, 0, 'after canceling')
    ok(await receive(order, item, [10])); await s.settles(item, 10, 0, 'after receiving again')
    await refusedUndo(canceled); await s.settles(item, 10, 0, 'after the refused undo')
    const bill = (quantity) => post('bills', { supplierId, orderId: order.id, billedOn: day(), lines: [{ orderLineId: order.lines[0].id, name: 'Beans', quantity, unitCost: 4 }] })
    const wrong = ok(await bill(10)).body.id; const gone = ok(await remove(`bills/${wrong}`)); ok(await bill(10)); await refusedUndo(gone)
    expect((await view(order.id)).order.lines[0].billed === '10', 'billed twice')
  },
  'An order with any bill can’t be canceled, and serial numbers have to match the count': async () => {
    const item = await s.product('p-count'); const supplierId = await supplier('Count'); const order = await placed(supplierId, [lineOf(item, 3, 4)])
    refused(await receive(order, item, [], { lines: [{ orderLineId: order.lines[0].id, quantity: 3, serialNumbers: [`${tag}-1`, `${tag}-2`] }] }), 422, 'serial')
    ok(await post('bills', { supplierId, orderId: order.id, billedOn: day(), lines: [{ name: 'Handling', quantity: 1, unitCost: 5 }] }))
    refused(await step(order.id, 'cancel'), 422, 'already received or billed')
  },
  'Five clicks receive the goods once': async () => {
    const item = await s.product('p-race')
    const order = await placed(await supplier('Race'), [lineOf(item, 10, 4)])
    const tries = await Promise.all(Array.from({ length: 5 }, () => receive(order, item, [10])))
    expect(tries.filter((one) => one.ok).length === 1 && tries.filter((one) => !one.ok).every((one) => one.status === 422), tries.map(show).join(' | '))
    await s.settles(item, 10, 0, 'after five clicks')
  },
  'The average cost includes shipping and old stock': async () => {
    const item = await s.product('p-avg', { onHand: 10 })
    const supplierId = await supplier('Average')
    ok(await post(`costs/${item.variant}`, { unitCost: 6 })); same((await cost(item)).average, 6, 'typed cost')
    // 30 pieces at 9 with 30 of shipping cost 10 each: (10 x 6 + 30 x 10) / 40 = 9
    ok(await receive(await placed(supplierId, [lineOf(item, 30, 9)], { shipping: 30 }), item, [30]))
    same((await cost(item)).average, 9, 'average after receiving')
    expect((await cost(item)).entries.length === 2 && (await cost(item)).currency === 'USD', 'history')
  },
  'Canceling a receipt takes the goods and their cost out again': async () => {
    const item = await s.product('p-cancel')
    const supplierId = await supplier('Cancel')
    const first = await placed(supplierId, [lineOf(item, 10, 4)]); ok(await receive(first, item, [10]))
    const second = await placed(supplierId, [lineOf(item, 10, 8)]); const wrong = ok(await receive(second, item, [10]))
    same((await cost(item)).average, 6, 'average of both')
    const third = await placed(supplierId, [lineOf(item, 20, 7)]); ok(await receive(third, item, [20])); same((await cost(item)).average, 6.5, 'average of three')
    const canceled = ok(await remove(`receipts/${wrong.body.id}`)); await s.settles(item, 30, 0, 'after canceling')
    same((await cost(item)).average, 6, 'average without the canceled one')
    const { order, receipts } = await view(second.id)
    expect(order.status === 'ordered' && receipts[0].canceledAt, JSON.stringify(receipts)); refused(await remove(`receipts/${wrong.body.id}`), 422, 'already canceled')
    await s.undo(canceled); await s.settles(item, 40, 0, 'after undo'); same((await cost(item)).average, 6.5, 'average after undo')
    await s.undo(wrong); await s.settles(item, 30, 0, 'after undoing the receipt itself'); same((await cost(item)).average, 6, 'average after both undos')
  },
  'Undo right after receiving puts everything back': async () => {
    const item = await s.product('p-undo')
    const order = await placed(await supplier('Undo'), [lineOf(item, 5, 4)])
    const received = ok(await receive(order, item, [5])); await s.settles(item, 5, 0, 'received')
    await s.undo(received); await s.settles(item, 0, 0, 'undone')
    expect((await view(order.id)).order.status === 'ordered' && (await cost(item)).average === null, 'order or cost stayed')
    ok(await receive(order, item, [5])); await s.settles(item, 5, 0, 'received again')
  },
  'Shipped goods can’t be taken back out': async () => {
    const item = await s.product('p-gone')
    const order = await placed(await supplier('Gone'), [lineOf(item, 10, 4)])
    const received = ok(await receive(order, item, [10])); await s.settles(item, 10, 0, 'received')
    const sale = await s.order(item, 6); await s.settles(item, 10, 6, 'on hold'); ok(await s.ship(sale, 6)); await s.settles(item, 4, 0, 'shipped')
    refused(await remove(`receipts/${received.body.id}`), 409, 'already been shipped'); await s.settles(item, 4, 0, 'after the refusal')
    expect(!(await view(order.id)).receipts[0].canceledAt, 'receipt was canceled anyway'); same((await cost(item)).average, 4, 'cost')
  },
  'A sales order that waits for goods gets them, and a canceled receipt frees them': async () => {
    const item = await s.product('p-wait')
    await s.order(item, 8)
    const order = await placed(await supplier('Wait'), [lineOf(item, 10, 4)])
    const received = ok(await receive(order, item, [10])); await s.settles(item, 10, 8, 'goods on hold for the waiting order')
    ok(await remove(`receipts/${received.body.id}`)); await s.settles(item, 0, 0, 'after canceling')
  },
  'Two lines of one product come in as one': async () => {
    const item = await s.product('p-twice')
    const order = await placed(await supplier('Twice'), [lineOf(item, 5, 4), lineOf(item, 5, 8)])
    ok(await receive(order, item, [5, 5])); await s.settles(item, 10, 0, 'both lines'); same((await cost(item)).average, 6, 'average')
  },
  'Products with lots and serial numbers ask for them': async () => {
    const [lots, serials] = await Promise.all([s.product('p-lot'), s.product('p-serial')])
    await s.post('/api/wms/inventory-profiles', { ...s.scope, catalogProductId: lots.product, catalogVariantId: lots.variant, defaultUom: 'pc', trackLot: true, trackExpiration: true, defaultStrategy: 'fefo' })
    await s.post('/api/wms/inventory-profiles', { ...s.scope, catalogProductId: serials.product, catalogVariantId: serials.variant, defaultUom: 'pc', trackSerial: true, defaultStrategy: 'fifo' })
    const order = await placed(await supplier('Lots'), [lineOf(lots, 5, 4), lineOf(serials, 2, 100)])
    const needs = ok(await get(`orders/${order.id}/receiving`)).body
    expect(needs.tracking[lots.variant].lot && needs.tracking[lots.variant].expiry && needs.tracking[serials.variant].serial && needs.places.some((place) => place.warehouseId === lots.warehouse), JSON.stringify(needs).slice(0, 300))
    const send = (first, second) => receive(order, lots, [], { lines: [{ orderLineId: order.lines[0].id, quantity: 5, ...first }, { orderLineId: order.lines[1].id, quantity: 2, ...second }] })
    refused(await send({}, { serialNumbers: ['A', 'B'] }), 422, 'lot number'); refused(await send({ lotNumber: 'L1' }, { serialNumbers: ['A', 'B'] }), 422, 'expiration')
    refused(await send({ lotNumber: 'L1', expiresOn: day(90) }, { serialNumbers: ['A', 'A'] }), 422, 'serial')
    const saved = ok(await send({ lotNumber: 'L1', expiresOn: day(90) }, { serialNumbers: ['A', 'B'] })); await s.settles(lots, 5, 0, 'lots'); await s.settles(serials, 2, 0, 'serials')
    const { rows } = await db.query('select lot_number, expires_at from wms_inventory_lots where catalog_variant_id = $1', [lots.variant])
    expect(rows.length === 1 && rows[0].lot_number === 'L1' && rows[0].expires_at?.toISOString().startsWith(day(90)), JSON.stringify(rows))
    ok(await remove(`receipts/${saved.body.id}`)); await s.settles(lots, 0, 0, 'lots back out'); await s.settles(serials, 0, 0, 'serials back out')
  },
  'A placed order follows what happened to it': async () => {
    const [item, other] = await Promise.all([s.product('p-edit'), s.product('p-edit2')])
    const order = await placed(await supplier('Edit'), [lineOf(item, 10, 4), lineOf(other, 5, 2)])
    ok(await receive(order, item, [4])); const { order: now } = await view(order.id)
    const change = (changes) => put(`orders/${order.id}`, asBody(now, changes))
    const lines = asBody(now).lines
    refused(await change({ lines: [{ ...lines[0], quantity: 3 }, lines[1]] }), 422, 'can’t be lower')
    refused(await change({ lines: [lines[1]] }), 422, 'has to stay'); refused(await change({ lines: [{ ...lines[0], unitCost: 5 }, lines[1]] }), 422, 'already received at this cost')
    refused(await change({ shipping: 5 }), 422, 'can’t change'); refused(await step(order.id, 'cancel'), 422, 'close the order')
    const saved = ok(await change({ lines: [{ ...lines[0], quantity: 12 }] })); same((await view(order.id)).order.total, 48, 'new total')
    expect((await view(order.id)).order.lines[0].received === '4', 'lost what was received')
    await s.undo(saved); expect((await view(order.id)).order.lines.length === 2, 'undo did not bring the line back')
    ok(await step(order.id, 'close')); refused(await receive(order, item, [1]), 422, 'nothing left to receive'); refused(await change({ note: 'x' }), 422, 'closed')
    ok(await step(order.id, 'reopen')); expect((await view(order.id)).order.status === 'partly_received', 'did not reopen')
  },
  'A draft can be deleted, a placed order can only be canceled': async () => {
    const supplierId = await supplier('Steps'); const lines = [{ name: 'Sign', quantity: 1, unitCost: 40 }]
    const draft = ok(await post('orders', { supplierId, lines })).body.id
    const deleted = ok(await remove(`orders/${draft}`)); refused(await get(`orders/${draft}`), 404, 'no longer'); await s.undo(deleted); ok(await get(`orders/${draft}`))
    const order = await placed(supplierId, lines); refused(await step(order.id, 'place'), 422, 'already placed'); refused(await remove(`orders/${order.id}`), 422, 'Only drafts')
    const canceled = ok(await step(order.id, 'cancel')); expect((await view(order.id)).order.status === 'canceled', 'not canceled')
    await s.undo(canceled); expect((await view(order.id)).order.status === 'ordered', 'undo did not reopen it')
    refused(await remove(`suppliers/${supplierId}`), 422, 'Deactivate the supplier')
  },
  'A bill follows the order and can’t charge twice': async () => {
    const item = await s.product('p-bill'); const supplierId = await supplier('Bill', { paymentTermsDays: 10 })
    const order = await placed(supplierId, [lineOf(item, 10, 4, { taxRate: 10 })], { shipping: 6 })
    ok(await receive(order, item, [10]))
    const line = (quantity) => ({ orderLineId: order.lines[0].id, name: 'Beans', quantity, unitCost: 4, taxRate: 10 })
    const bill = (lines, extra = {}) => post('bills', { supplierId, orderId: order.id, billedOn: day(), lines, ...extra })
    const first = ok(await bill([line(6), { kind: 'shipping', name: 'Shipping', quantity: 1, unitCost: 6 }], { supplierReference: `INV-${tag}` })).body.id
    const { body } = await get(`bills/${first}`)
    same(body.total, 32.4, 'total'); same(body.due, 32.4, 'due')
    expect(body.dueOn === day(10) && body.status === 'unpaid' && /^BILL-\d{5}$/.test(body.number) && body.orderNumber === order.number, JSON.stringify(body))
    refused(await bill([line(5)]), 422, 'only 4 remain'); refused(await bill([line(1), { kind: 'shipping', name: 'Shipping', quantity: 1, unitCost: 6 }]), 422, 'already billed')
    refused(await bill([line(1)], { supplierReference: `inv-${tag}` }), 422, body.number)
    const { order: after, bills } = await view(order.id); expect(after.lines[0].billed === '6' && after.shippingBilled && bills.length === 1, JSON.stringify(after))
    ok(await bill([line(4)])); refused(await step(order.id, 'cancel'), 422, 'already received or billed')
  },
  'Payments bring a bill down to zero, never below': async () => {
    const supplierId = await supplier('Pay')
    const id = ok(await post('bills', { supplierId, billedOn: day(-40), dueOn: day(-10), lines: [{ name: 'Rent', quantity: 1, unitCost: 100 }] })).body.id
    const now = async () => (await get(`bills/${id}`)).body; const pay = (amount, extra = {}) => post(`bills/${id}/payments`, { amount, paidOn: day(), ...extra })
    expect((await now()).status === 'overdue', 'not overdue')
    ok(await pay(60, { reference: 'Wire 77' })); const part = await now(); expect(part.status === 'overdue' && part.payments[0].reference === 'Wire 77', JSON.stringify(part)); same(part.due, 40, 'due')
    refused(await pay(40.01), 422, 'exceeds the balance due'); refused(await remove(`bills/${id}`), 422, 'Delete the payments')
    refused(await put(`bills/${id}`, { supplierId, billedOn: day(-40), lines: [{ name: 'Rent', quantity: 1, unitCost: 50 }] }), 422, 'already paid')
    const tries = await Promise.all(Array.from({ length: 4 }, () => pay(40))); expect(tries.filter((one) => one.ok).length === 1, tries.map(show).join(' | '))
    expect((await now()).status === 'paid', 'not paid')
    const { rows: [row] } = await db.query('select reference from purchasing_payments where bill_id = $1 and reference is not null', [id]); expect(!row.reference.includes('Wire'), 'reference is readable')
    const removed = ok(await remove(`bills/${id}/payments`, { paymentId: part.payments[0].id })); same((await now()).due, 60, 'due after removing')
    await s.undo(removed); same((await now()).due, 0, 'due after undo')
    const owed = (await get(`suppliers?search=${encodeURIComponent(`pay ${tag}`)}`)).body.items[0].owed; same(owed, 0, 'owed')
  },
  'A bill can be changed and canceled': async () => {
    const supplierId = await supplier('Bill2'); const lines = [{ name: 'Rent', quantity: 1, unitCost: 100 }]
    const id = ok(await post('bills', { supplierId, billedOn: day(), lines })).body.id; const { body } = await get(`bills/${id}`)
    ok(await put(`bills/${id}`, { supplierId, billedOn: day(), dueOn: day(3), note: 'Checked', lines: [{ ...lines[0], id: body.lines[0].id, unitCost: 80 }] }))
    const { body: changed } = await get(`bills/${id}`); same(changed.total, 80, 'total'); expect(changed.lines[0].id === body.lines[0].id && changed.dueOn === day(3) && changed.note === 'Checked', JSON.stringify(changed))
    refused(await put(`bills/${id}`, { supplierId, billedOn: day(), dueOn: day(-3), lines }), 422, 'before the bill date')
    const canceled = ok(await remove(`bills/${id}`)); expect((await get(`bills/${id}`)).body.status === 'canceled', 'not canceled'); refused(await post(`bills/${id}/payments`, { amount: 1, paidOn: day() }), 422, 'canceled')
    await s.undo(canceled); expect((await get(`bills/${id}`)).body.status === 'unpaid', 'undo')
  },
  'Another currency uses the rate on the order': async () => {
    const item = await s.product('p-eur'); const supplierId = await supplier('Euro', { currencyCode: 'EUR' })
    const order = await placed(supplierId, [lineOf(item, 10, 10)], { exchangeRate: '1.1' }); expect(order.currencyCode === 'EUR' && order.exchangeRate === '1.1', JSON.stringify(order))
    ok(await receive(order, item, [10])); same((await cost(item)).average, 11, 'cost in dollars')
    ok(await post('bills', { supplierId, orderId: order.id, billedOn: day(), lines: [{ orderLineId: order.lines[0].id, name: 'x', quantity: 10, unitCost: 10 }] }))
    same((await get(`suppliers?search=${encodeURIComponent(`euro ${tag}`)}`)).body.items[0].owed, 110, 'owed in dollars')
    const { base, items } = ok(await get('currencies')).body; expect(base === 'USD' && items.some((one) => one.code === 'USD' && one.rate === '1'), JSON.stringify(items))
  },
  'Wrong input is refused': async () => {
    const supplierId = await supplier('Wrong'); const line = { name: 'x', quantity: 1, unitCost: 1 }
    for (const lines of [[], [{ ...line, quantity: 0 }], [{ ...line, quantity: -1 }], [{ ...line, unitCost: -1 }], [{ ...line, unitCost: 'abc' }], [{ quantity: 1, unitCost: 1 }], [{ ...line, quantity: 1.23456 }], [{ ...line, taxRate: 101 }]]) {
      const response = await post('orders', { supplierId, lines }); expect(response.status === 400, `${JSON.stringify(lines)} -> ${show(response)}`)
    }
    refused(await post('orders', { supplierId, lines: [{ variantId: randomUUID(), quantity: 1, unitCost: 1 }] }), 422, 'no longer exists'); refused(await post('orders', { supplierId: randomUUID(), lines: [line] }), 422, 'supplier no longer')
    expect((await get('orders/not-an-id')).status === 400, 'strange id'); expect((await get(`orders/${randomUUID()}`)).status === 404, 'unknown id')
    expect((await post('orders', { supplierId, lines: [line], organizationId: randomUUID() })).status === 400, 'a chosen company was accepted')
  },
  'Products to order show stock and the last price of this supplier': async () => {
    const item = await s.product('p-find', { onHand: 7 }); const supplierId = await supplier('Find')
    const find = async () => (await get(`products?supplierId=${supplierId}&search=p-find-${tag}`)).body.items[0]
    const fresh = await find(); expect(Number(fresh.onHand) === 7 && fresh.lastCost === null && fresh.variantId === item.variant, JSON.stringify(fresh))
    await placed(supplierId, [lineOf(item, 1, '3.75')]); const { lastCost } = await find(); expect(Number(lastCost.amount) === 3.75 && lastCost.currency === 'USD', JSON.stringify(lastCost))
  },
  'Lists filter and sort': async () => {
    const supplierId = await supplier('Lists'); const item = await s.product('p-list')
    const early = await placed(supplierId, [lineOf(item, 1, 5)], { expectedOn: day(-2) }); const late = await placed(supplierId, [lineOf(item, 1, 50)], { expectedOn: day(9) }); await placed(supplierId, [{ name: 'Fee', quantity: 1, unitCost: 9 }])
    const list = async (query) => ok(await get(`orders?supplierId=${supplierId}&${query}`)).body
    const waiting = await list('awaiting=true&sortField=expectedOn&sortDir=asc'); expect(waiting.total === 2 && waiting.items[0].id === early.id && waiting.items[0].late && !waiting.items[1].late, JSON.stringify(waiting))
    expect((await list('sortField=total&sortDir=desc')).items[0].id === late.id, 'sorting'); expect((await list(`search=p-list-${tag}`)).total === 2, 'search by product'); expect((await list('status=received')).total === 0, 'status')
    const second = await list('pageSize=2&page=2'); expect(second.items.length === 1 && second.totalPages === 2, JSON.stringify(second))
  },
  'Custom fields are saved, shown in the list and undone': async () => {
    const key = `ref_${tag}`
    await s.post('/api/entities/definitions', { entityId: 'purchasing:purchasing_order', key, kind: 'text', configJson: { label: 'Ref', formEditable: true, listVisible: true } })
    const supplierId = await supplier('Custom'); const lines = [{ name: 'x', quantity: 1, unitCost: 1 }]
    const id = ok(await post('orders', { supplierId, lines, customFields: { [key]: 'A1' } })).body.id
    expect((await view(id)).order.custom[key] === 'A1', JSON.stringify((await view(id)).order.custom)); expect((await get(`orders?supplierId=${supplierId}`)).body.items[0].custom[key] === 'A1', 'list')
    const changed = ok(await put(`orders/${id}`, { supplierId, lines, customFields: { [key]: 'B2' } })); expect((await view(id)).order.custom[key] === 'B2', 'change'); await s.undo(changed); expect((await view(id)).order.custom[key] === 'A1', 'undo')
  },
  'Old undo is refused after a newer change': async () => {
    const supplierId = await supplier('Stale'); const lines = [{ name: 'x', quantity: 1, unitCost: 1 }]
    const id = ok(await post('orders', { supplierId, lines })).body.id; const first = ok(await put(`orders/${id}`, { supplierId, lines, note: 'one' })); ok(await put(`orders/${id}`, { supplierId, lines, note: 'two' }))
    await s.undo(first).then(() => expect(false, 'old undo was accepted'), () => {}); expect((await view(id)).order.note === 'two', 'note was lost')
  },
  'History names every step': async () => {
    const supplierId = await supplier('Log'); const order = await placed(supplierId, [{ name: 'x', quantity: 1, unitCost: 1 }])
    const { items } = await s.get(`/api/audit_logs/audit-logs/actions?resourceKind=purchasing.order&resourceId=${order.id}`)
    const names = items.map((entry) => entry.actionLabel).sort().join(); expect(names === 'Create purchase order,Place purchase order', names)
  },
  'Staff without the permission see nothing': async () => {
    const { get: read, post: write } = api(await signIn('employee@acme.com'))
    for (const path of ['suppliers', 'orders', 'bills', `costs/${randomUUID()}`, 'products']) expect((await read(path)).status === 403, `${path} was open`)
    expect((await write('orders', {})).status === 403 && (await call(null, 'GET', '/api/purchasing/orders')).status === 401, 'writing or signed out')
  },
  'Another company sees and changes nothing': async () => {
    if (!process.env.OTHER_EMAIL) return
    const other = api(await signIn(process.env.OTHER_EMAIL, process.env.OTHER_PASSWORD)); const item = await s.product('p-other'); const supplierId = await supplier('Mine')
    const order = await placed(supplierId, [lineOf(item, 5, 4)]); const receipt = ok(await receive(order, item, [2])).body.id; const bill = ok(await post('bills', { supplierId, billedOn: day(), lines: [{ name: 'x', quantity: 1, unitCost: 1 }] })).body.id
    for (const path of [`suppliers/${supplierId}`, `orders/${order.id}`, `orders/${order.id}/receiving`, `bills/${bill}`]) expect((await other.get(path)).status === 404, `${path} was open`)
    for (const response of await Promise.all([
      other.put(`suppliers/${supplierId}`, { name: 'Theirs' }), other.remove(`suppliers/${supplierId}`), other.put(`orders/${order.id}`, asBody(order)), other.post(`orders/${order.id}/status`, { step: 'close' }), other.remove(`receipts/${receipt}`),
      other.post('receipts', { orderId: order.id, warehouseId: item.warehouse, locationId: item.shelves[0], lines: [{ orderLineId: order.lines[0].id, quantity: 1 }] }), other.post(`bills/${bill}/payments`, { amount: 1, paidOn: day() }), other.remove(`bills/${bill}`),
    ])) expect(response.status === 404, show(response))
    for (const list of ['suppliers', 'orders', 'bills']) expect(!JSON.stringify((await other.get(`${list}?search=${encodeURIComponent(tag)}`)).body).includes(tag), `${list} leaked`)
    expect((await other.get(`products?search=p-other-${tag}`)).body.items.length === 0 && (await other.get(`costs/${item.variant}`)).body.average === null, 'product or cost leaked'); refused(await other.post(`costs/${item.variant}`, { unitCost: 1 }), 422, 'no longer')
    refused(await other.post('orders', { supplierId, lines: [{ name: 'x', quantity: 1, unitCost: 1 }] }), 422, 'supplier no longer'); await s.settles(item, 2, 0, 'stock')
  },
}

await runCases(cases, { atOnce: 5, done: () => db.end() })
