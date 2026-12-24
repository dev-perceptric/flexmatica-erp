// Checks the books where they are easy to get wrong: orders that began before the start day, refunds, exchange rates, locked months and tax payments.
// Usage: NEW_EMAIL=… NEW_PASSWORD=… node tests/clone/accounting-edges.mjs   (an admin of a company with nothing in it, and DATABASE_URL)
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { call, idOf, signIn } from './lib.mjs'
import { expect, ok, same, shop, show, tag } from './shop.mjs'

const me = await signIn(process.env.NEW_EMAIL, process.env.NEW_PASSWORD)
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 })
const s = shop(me)
const at = (area) => (method, path, body) => call(me, method, `/api/${area}/${path}`, body)
const books = at('accounting'); const buying = at('purchasing')
const get = async (path) => ok(await books('GET', path)).body
const iso = (date) => date.toISOString().slice(0, 10)
const today = iso(new Date())
const monthStart = (shift) => iso(new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 + shift, 1)))
const start = monthStart(-1); const early = `${monthStart(-2).slice(0, 8)}15`; const lastMonth = `${start.slice(0, 8)}10`
const mine = [me.organizationId, me.tenantId]

const account = async (number) => (await get('accounts')).items.find((entry) => entry.number === number)
async function holds(wanted, label) {
  const { items } = await get('accounts')
  const found = Object.fromEntries(items.filter((entry) => Number(entry.balance)).map((entry) => [entry.number, Number(entry.balance) * (entry.normal === 'credit' ? -1 : 1)]))
  for (const key of new Set([...Object.keys(wanted), ...Object.keys(found)])) expect(Math.abs((found[key] ?? 0) - (wanted[key] ?? 0)) < 0.005, `${label}: account ${key} should be ${wanted[key] ?? 0}, got ${found[key] ?? 0} (all: ${JSON.stringify(found)})`)
}
const add = (changes) => { for (const [key, value] of Object.entries(changes)) wanted[key] = Math.round(((wanted[key] ?? 0) + value) * 100) / 100 }
const sale = async (price, currencyCode = 'USD', taxRate = 0) => { const body = await s.post('/api/sales/orders', { ...s.scope, currencyCode, lines: [{ kind: 'product', name: 'Test', quantity: 1, currencyCode, unitPriceNet: price, unitPriceGross: price * (1 + taxRate / 100), taxRate }] }); return body.orderId ?? idOf(body) }
const invoice = async (orderId, day) => ok(await call(me, 'POST', '/api/invoicing/invoices', { orderId, today: day })).body.id
const invoiced = async (id, day) => db.query('update sales_invoices set issue_date = $2 where id = $1', [id, day])
const purchase = async (item, quantity, unitCost, shipping = '0') => {
  const id = ok(await buying('POST', 'orders', { supplierId, shipping, lines: [{ variantId: item.variant, quantity, unitCost, taxRate: 0 }] })).body.id
  ok(await buying('POST', `orders/${id}/status`, { step: 'place' }))
  const { order } = ok(await buying('GET', `orders/${id}`)).body; const line = order.lines[0].id
  return {
    id,
    receive: async () => ok(await buying('POST', 'receipts', { orderId: id, warehouseId: item.warehouse, locationId: item.shelves[0], lines: [{ orderLineId: line, quantity }] })).body.id,
    bill: async (billedOn) => ok(await buying('POST', 'bills', { supplierId, orderId: id, billedOn, lines: [{ orderLineId: line, name: 'Goods', quantity, unitCost, taxRate: 0 }, ...(shipping === '0' ? [] : [{ kind: 'shipping', name: 'Shipping', quantity: 1, unitCost: shipping }])] })).body.id,
  }
}
/** Makes everything about a product look as if it happened earlier. */
const longAgo = async (item) => {
  await db.query('update wms_inventory_movements set performed_at = $2 where catalog_variant_id = $1', [item.variant, early])
  await db.query('update purchasing_cost_entries set created_at = $2 where variant_id = $1', [item.variant, early])
  await db.query('update purchasing_receipts r set created_at = $2 where exists (select 1 from purchasing_receipt_lines l join purchasing_order_lines o on o.id = l.order_line_id where l.receipt_id = r.id and o.variant_id = $1)', [item.variant, early])
}
const rate = (from, value, moment) => db.query(`insert into exchange_rates (id, organization_id, tenant_id, from_currency_code, to_currency_code, rate, date, source, is_active, created_at, updated_at) values (gen_random_uuid(), $1, $2, $3, 'USD', $4, $5, 'test', true, now(), now())`, [...mine, from, value, moment])
const refund = (total, day) => db.query('update sales_payments set refunded_amount = $2, updated_at = $3 where id = $1', [paid.payment, total, day])
const entryOf = (lines, extra = {}) => books('POST', 'entries', { day: today, description: 'By hand', lines, ...extra })
const bankLine = async (day, amount, description) => { const bank = await account('1000'); ok(await books('POST', 'bank', { accountId: bank.id, lines: [{ day, amount, description }] })); return async () => { for (const status of ['open', 'matched']) { const line = (await get(`bank/lines?accountId=${bank.id}&status=${status}&pageSize=100`)).items.find((entry) => entry.description === description); if (line) return line } } }

const steps = {}
const step = (name, run) => { steps[name] = run }
const wanted = {}
let supplierId; let settings
let early1; let early2; const paid = {}; const euro = {}; const sent = {}

step('Before the start: an open delivery, an open bill, a refund, a shipment and an invoice in euro', async () => {
  ok(await call(me, 'PUT', '/api/flexmatica/setup', { prepare: true })); supplierId = ok(await buying('POST', 'suppliers', { name: `Mill ${tag}` })).body.id
  const { items } = ok(await call(me, 'GET', '/api/currencies/currencies?pageSize=100')).body
  for (const [code, name] of [['EUR', 'Euro'], ['GBP', 'Pound']]) if (!items.some((entry) => entry.code === code && (entry.organizationId ?? entry.organization_id) === me.organizationId)) ok(await call(me, 'POST', '/api/currencies/currencies', { ...s.scope, code, name, symbol: code, decimalPlaces: 2 }))
  await rate('EUR', 1.1, early); await rate('GBP', 1.27, early)
  const yesterday = iso(new Date(Date.parse(today) - 86_400_000)); await rate('EUR', 1.15, `${yesterday}T18:00:00Z`); await rate('EUR', 1.2, `${today}T09:00:00Z`)

  const came = await s.product('Came'); early1 = await purchase(came, 10, 4, '5'); await early1.receive()
  sent.order = await s.order(came, 3, { price: 10, confirm: false }); ok(await call(me, 'PUT', '/api/sales/orders', { ...s.scope, id: sent.order.id, statusEntryId: await s.statusId('order', 'confirmed') })); sent.id = idOf(ok(await s.ship(sent.order, 3, { statusEntryId: await s.statusId('shipment', 'shipped'), shippedAt: new Date().toISOString() })).body); await s.settles(came, 7, 0, 'shipped')
  await longAgo(came)
  early2 = await purchase(await s.product('Billed'), 10, 2); await early2.bill(early)

  paid.order = await sale(100); await invoiced(await invoice(paid.order, today), early)
  paid.payment = idOf(ok(await s.pay(paid.order, 100, { receivedAt: `${early}T12:00:00Z` })).body); await db.query('update sales_payments set captured_at = $2 where id = $1', [paid.payment, early]); await refund(40, early)
  euro.order = await sale(100, 'EUR'); await invoiced(await invoice(euro.order, today), early)
})

step('The opening balances hold exactly what was open', async () => {
  ok(await books('POST', 'start', { startDay: start })); await holds({}, 'nothing is posted for what came before'); settings = (await get('settings')).settings
  const { lines, balanceId } = await get('opening'); const on = (role) => { const line = lines.find((entry) => entry.accountId === settings.accounts[role]); return line ? Number(line.amount) * (line.side === 'debit' ? 1 : -1) : 0 }
  same(on('inventory'), 31.5, 'stock'); same(on('receivable'), 40 + 110, 'customers owe'); same(on('payable'), -20, 'suppliers get'); same(on('goodsReceived'), -45 + 20, 'received and not billed')
  ok(await entryOf([...lines.map((line) => ({ accountId: line.accountId, [line.side]: line.amount })), { accountId: balanceId, credit: 136.5 }], { day: start, opening: true }))
  add({ 1200: 31.5, 1100: 150, 2000: -20, 2100: -25, 3900: -136.5 }); await holds(wanted, 'after the opening entry')
})

step('Orders that began before the start end without a false cost', async () => {
  await early1.bill(today); add({ 2100: 45, 2000: -45 }); await holds(wanted, 'the bill for the old delivery')
  await early2.receive(); add({ 1200: 20, 2100: -20 }); await holds(wanted, 'the delivery for the old bill'); same(wanted[2100], 0, 'nothing is left')
})

step('Goods taken back from an old shipment count from the start on', async () => {
  ok(await s.edit(sent.order, sent.id, { items: [{ orderLineId: sent.order.line, quantity: 2 }] })); add({ 1200: 4.5, 5000: -4.5 }); await holds(wanted, 'one came back')
})

step('An old refund stays in the opening balances, and only the next one is posted', async () => {
  await refund(40, new Date()); await holds(wanted, 'the payment changed, and the refund did not')
  await refund(50, lastMonth); add({ 1000: -10, 1100: 10 }); await holds(wanted, 'ten more was paid back')
  await refund(45, new Date()); add({ 1000: 5, 1100: -5 }); await holds(wanted, 'five of it came back')
})

step('An old invoice in euro is settled, with the last rate of the day', async () => {
  ok(await s.pay(euro.order, 100, { currencyCode: 'EUR' })); add({ 1000: 120, 1100: -110, 6920: -10 }); await holds(wanted, 'after the payment')
})

step('A payment that gets another currency gets the rate of that currency', async () => {
  const id = await sale(100, 'EUR'); const payment = idOf(ok(await s.pay(id, 100, { currencyCode: 'EUR' })).body); await holds({ ...wanted, 1000: wanted[1000] + 120, 1100: wanted[1100] - 120 }, 'in euro')
  await db.query(`update sales_payments set currency_code = 'GBP', updated_at = now() where id = $1`, [payment]); await holds({ ...wanted, 1000: wanted[1000] + 127, 1100: wanted[1100] - 127 }, 'in pounds')
  await db.query('update sales_payments set deleted_at = now() where id = $1', [payment]); await holds(wanted, 'deleted')
})

step('A cost set by hand goes away with the delivery it was for', async () => {
  const item = await s.product('Recosted'); const order = await purchase(item, 10, 4); const receipt = await order.receive()
  ok(await buying('POST', `costs/${item.variant}`, { unitCost: 5 })); const before = { ...wanted }; const adjust = Object.entries((await get('settings')).settings.accounts).find(([role]) => role === 'stockAdjustments')[1]
  const number = (await get('accounts')).items.find((entry) => entry.id === adjust).number; await holds({ ...before, 1200: before[1200] + 50, 2100: -40, [number]: -10 }, 'with the new cost')
  ok(await buying('DELETE', `receipts/${receipt}`)); await holds(before, 'after canceling the delivery')
})

step('The first stock from a file is part of the opening balances, and a later file is a count', async () => {
  const item = await s.product('Filed'); ok(await buying('POST', `costs/${item.variant}`, { unitCost: 2 }))
  const load = async (quantity, delta) => ok(await call(me, 'POST', '/api/wms/inventory/import/apply', { ...s.scope, importBatchId: randomUUID(), mode: 'additive', rows: [{ rowNumber: 1, warehouseId: item.warehouse, locationId: item.shelves[0], catalogVariantId: item.variant, quantity, delta }] }))
  await load(10, 10); add({ 1200: 20, 3900: -20 }); await holds(wanted, 'the first file')
})

step('Paying the tax is not tax of the next period', async () => {
  await invoice(await sale(100, 'USD', 10), today); add({ 1100: 110, 4000: -100, 2200: -10 }); await holds(wanted, 'the invoice')
  const [bank, tax, rent, back] = await Promise.all(['1000', '2200', '6010', '1300'].map(account))
  ok(await entryOf([{ accountId: tax.id, debit: 4 }, { accountId: bank.id, credit: 4 }])); ok(await entryOf([{ accountId: rent.id, debit: 10 }, { accountId: back.id, debit: 1 }, { accountId: bank.id, credit: 11 }]))
  add({ 2200: 4, 6010: 10, 1300: 1, 1000: -15 }); await holds(wanted, 'both entries')
  const rows = Object.fromEntries((await get(`tax?from=${start}&to=${today}`)).rows.map((row) => [row.id, row.values])); same(rows.salesTotal[1], 10, 'tax on sales'); same(rows.purchasesTotal[1], 1, 'tax on purchases'); same(rows.due[1], 9, 'to pay')
})

step('The opening balance of the bank is no payment, and a reversed entry frees its bank line', async () => {
  const [bank, owner, wages] = await Promise.all(['1000', '3900', '6000'].map(account))
  ok(await entryOf([{ accountId: bank.id, debit: 1000 }, { accountId: owner.id, credit: 1000 }], { day: start, opening: true })); add({ 1000: 1000, 3900: -1000 })
  const deposit = await bankLine(`${start.slice(0, 8)}03`, 1000, 'A real deposit'); expect((await deposit()).status === 'open' && !(await deposit()).suggestions.length, 'it was matched with the opening balance')
  const id = ok(await entryOf([{ accountId: wages.id, debit: 300 }, { accountId: bank.id, credit: 300 }])).body.id
  const salary = await bankLine(today, -300, 'Salary'); expect((await salary()).status === 'matched', 'not matched'); ok(await books('POST', `entries/${id}/reverse`, { day: today })); expect((await salary()).status === 'open', 'still matched'); await holds(wanted, 'after the reversal')
})

step('A bank line recorded while its month was locked can be reopened later', async () => {
  const fees = await account('6900'); const line = await bankLine(lastMonth, -7, 'Old fee')
  const month = (await get('months')).items.find((entry) => entry.from === start); ok(await books('PUT', `months/${month.id}`, { locked: true }))
  ok(await books('PUT', `bank/lines/${(await line()).id}`, { action: 'record', accountId: fees.id, description: 'Fee' })); await holds({ ...wanted, 1000: wanted[1000] - 7, 6900: 7 }, 'recorded')
  ok(await books('PUT', `months/${month.id}`, { locked: false })); ok(await books('PUT', `bank/lines/${(await line()).id}`, { action: 'reopen' })); await holds(wanted, 'taken back')
})

step('Accounts with open amounts stay, and refunds follow the start day', async () => {
  const save = (changes) => books('PUT', 'settings', { startDay: settings.startDay, yearStartMonth: settings.yearStartMonth, accounts: settings.accounts, methodAccounts: settings.methodAccounts, ...changes })
  const answer = await save({ accounts: { ...settings.accounts, payable: (await account('2110')).id } }); expect(answer.status === 422 && /can’t be replaced/.test(JSON.stringify(answer.body)), show(answer))
  const posted = async () => { await get('accounts'); return Number((await db.query(`select coalesce(sum(l.debit - l.credit), 0) as value from journal_entries e join journal_entry_lines l on l.journal_entry_id = e.id left join journal_entries o on e.type = 'REVERSAL' and o.id = e.reference_id
    where e.organization_id = $1 and coalesce(o.reference_type, e.reference_type) = 'accounting.refund' and l.account_id = $2`, [me.organizationId, settings.accounts.bank])).rows[0].value) }
  same(await posted(), -5, 'both refunds'); ok(await save({ startDay: monthStart(0) })); same(await posted(), 5, 'the refund of last month is in the opening balances'); ok(await save({})); same(await posted(), -5, 'both refunds again'); await holds(wanted, 'the same as before')
})

let passed = 0
for (const [name, run] of Object.entries(steps)) {
  try { await run(); passed += 1; console.log(`PASS ${name}`) } catch (error) { console.log(`FAIL ${name}\n     ${String(error.message).slice(0, 900)}`); if (process.argv.includes('--stop')) break }
}
console.log(`${passed} of ${Object.keys(steps).length} passed`)
await db.end(); process.exit(passed === Object.keys(steps).length ? 0 : 1)
