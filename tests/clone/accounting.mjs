// Checks the books: automatic entries, manual ones, months, bank matching and the statements, all with known numbers.
// Usage: NEW_EMAIL=… NEW_PASSWORD=… node tests/clone/accounting.mjs   (an admin of a company with nothing in it, and DATABASE_URL)
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { call, idOf, signIn, waitFor } from './lib.mjs'
import { expect, ok, same, shop, show, tag } from './shop.mjs'

const [me, other, worker] = await Promise.all([signIn(process.env.NEW_EMAIL, process.env.NEW_PASSWORD), signIn('admin@acme.com'), signIn('employee@acme.com')])
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 })
const s = shop(me)
const at = (area, session = me) => (method, path, body, headers) => call(session, method, `/api/${area}/${path}`, body, headers)
const books = at('accounting'); const buying = at('purchasing'); const billing = at('invoicing')
const get = async (path) => ok(await books('GET', path)).body
const refused = (response, status, words = '') => expect(response.status === status && JSON.stringify(response.body).toLowerCase().includes(words.toLowerCase()), `wanted ${status} "${words}", got ${show(response)}`)
const iso = (date) => date.toISOString().slice(0, 10)
const today = iso(new Date())
const monthStart = (shift) => iso(new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 + shift, 1)))
const start = monthStart(-2); const lastMonth = `${monthStart(-1).slice(0, 8)}10`
const year = `from=${start}&to=${today}`

/** Debit minus credit of every account that isn't zero, by number. */
async function balances() {
  const { items } = await get('accounts')
  return Object.fromEntries(items.filter((account) => Number(account.balance)).map((account) => [account.number, Number(account.balance) * (account.normal === 'credit' ? -1 : 1)]))
}
async function holds(wanted, label) {
  const found = await balances()
  for (const key of new Set([...Object.keys(wanted), ...Object.keys(found)])) expect(Math.abs((found[key] ?? 0) - (wanted[key] ?? 0)) < 0.005, `${label}: account ${key} should be ${wanted[key] ?? 0}, got ${found[key] ?? 0} (all: ${JSON.stringify(found)})`)
  expect(Math.abs(Object.values(found).reduce((sum, value) => sum + value, 0)) < 0.005, `${label}: the books don't add up`)
}
const account = async (number) => (await get('accounts')).items.find((entry) => entry.number === number)
const sheet = (rows) => Object.fromEntries(rows.map((row) => [row.id, row.values]))
const invoiceFor = async (orderId) => ok(await billing('POST', 'invoices', { orderId, today })).body.id
const sale = async (lines, extra = {}) => { const body = await s.post('/api/sales/orders', { ...s.scope, currencyCode: 'USD', lines: lines.map((line) => ({ kind: 'product', name: 'Test', currencyCode: extra.currencyCode ?? 'USD', taxRate: 0, unitPriceGross: line.unitPriceNet * (1 + (line.taxRate ?? 0) / 100), ...line })), ...extra }); return body.orderId ?? idOf(body) }

const steps = {}
const step = (name, run) => { steps[name] = run }
let item; let order; let payment; let bill; let supplierId; let rentLine; let rentBill; const wanted = {}

step('Before the start nothing is posted, and only an admin may start', async () => {
  ok(await call(me, 'PUT', '/api/flexmatica/setup', { prepare: true }))
  const overview = await get('overview'); expect(!overview.started && overview.currency === 'USD' && !overview.figures, JSON.stringify(overview))
  refused(await books('GET', `profit-and-loss?${year}`), 422, 'Activate accounting')
  refused(await at('accounting', worker)('GET', 'overview'), 403); refused(await at('accounting', null)('GET', 'overview'), 401)
  refused(await books('POST', 'start', { startDay: 'soon' }), 400)
})

step('Turning accounting on adds the accounts once', async () => {
  const answers = await Promise.all([1, 2].map(() => books('POST', 'start', { startDay: start })))
  expect(answers.map(({ status }) => status).sort().join() === '201,409', answers.map(show).join(' | '))
  const { items, types, roles, currency } = await get('accounts')
  expect(items.length > 35 && types.length > 15 && currency === 'USD' && Object.keys(roles).length === 16, `${items.length} accounts, ${types.length} kinds, ${Object.keys(roles).length} roles`)
  expect(items.every((entry) => entry.section && entry.name && Number(entry.balance) === 0), 'an account has no kind or name')
  await holds({}, 'at the start')
})

step('Accounts can be added, renamed and deleted, and used ones are kept', async () => {
  const { types } = await get('accounts'); const typeId = types.find((type) => type.number === '600').id
  const id = ok(await books('POST', 'accounts', { typeId, name: 'Coffee for the team' })).body.id
  const saved = await account('6100'); expect(saved?.id === id && saved.name === 'Coffee for the team' && saved.section === 'expense', JSON.stringify(saved))
  refused(await books('POST', 'accounts', { typeId, name: 'Wrong', number: '1234' }), 422, 'start with 6'); refused(await books('POST', 'accounts', { typeId, name: 'Twice', number: '6100' }), 409)
  ok(await books('PUT', `accounts/${id}`, { name: 'Team lunches', number: '6105' })); expect((await account('6105'))?.name === 'Team lunches', 'not renamed')
  ok(await books('DELETE', `accounts/${id}`)); expect(!(await account('6105')), 'still there')
  refused(await books('DELETE', `accounts/${(await account('4000')).id}`), 422, 'automatic postings')
})

step('Goods that come in, a sale, its delivery and its payment are posted', async () => {
  item = await s.product('Books')
  supplierId = ok(await buying('POST', 'suppliers', { name: `Mill ${tag}` })).body.id
  const orderId = ok(await buying('POST', 'orders', { supplierId, shipping: '5', lines: [{ variantId: item.variant, quantity: 10, unitCost: 4, taxRate: 10 }] })).body.id
  ok(await buying('POST', `orders/${orderId}/status`, { step: 'place' }))
  const { order: placed } = ok(await buying('GET', `orders/${orderId}`)).body
  ok(await buying('POST', 'receipts', { orderId, warehouseId: item.warehouse, locationId: item.shelves[0], lines: [{ orderLineId: placed.lines[0].id, quantity: 10 }] }))
  await holds({ 1200: 45, 2100: -45 }, 'after the delivery')
  bill = ok(await buying('POST', 'bills', { supplierId, orderId, billedOn: today, lines: [{ orderLineId: placed.lines[0].id, name: 'Beans', quantity: 10, unitCost: 4, taxRate: 10 }, { kind: 'shipping', name: 'Shipping', quantity: 1, unitCost: 5 }] })).body.id
  await holds({ 1200: 45, 1300: 4, 2000: -49 }, 'after the bill')

  const id = await sale([{ productId: item.product, productVariantId: item.variant, quantity: 6, unitPriceNet: 10, taxRate: 10 }])
  const line = (await s.get(`/api/sales/order-lines?orderId=${id}&page=1&pageSize=10`)).items[0].id; order = { id, line }
  ok(await call(me, 'PUT', '/api/sales/orders', { ...s.scope, id, statusEntryId: await s.statusId('order', 'confirmed') })); await s.settles(item, 10, 6, 'held')
  await holds({ 1200: 45, 1300: 4, 2000: -49 }, 'an order alone changes nothing')
  order.invoice = await invoiceFor(id)
  ok(await s.ship(order, 2, { statusEntryId: await s.statusId('shipment', 'shipped'), shippedAt: new Date().toISOString() })); await s.settles(item, 8, 4, 'shipped')
  payment = idOf(ok(await s.pay(id, 66)).body)
  ok(await buying('POST', `bills/${bill}/payments`, { amount: 49, paidOn: today }))
  Object.assign(wanted, { 1000: 17, 1200: 36, 1300: 4, 2200: -6, 4000: -60, 5000: 9 }); await holds(wanted, 'after the sale')
  const { figures, checks, problems, waiting } = await get('overview')
  same(figures.cash, 17, 'cash'); same(figures.owedToYou, 0, 'owed'); same(figures.youOwe, 0, 'owe'); same(figures.profitThisYear, 51, 'profit')
  expect(problems.total === 0 && waiting === 0 && checks.length === 3 && checks.every((check) => check.ok && Math.abs(Number(check.difference)) < 0.01), JSON.stringify({ checks, problems }))
})

step('Looking again posts nothing twice, also when many people look at once', async () => {
  const count = async () => (await get('entries')).total
  const before = await count(); await Promise.all(Array.from({ length: 6 }, () => get('overview'))); expect(await count() === before, `${before} entries became ${await count()}`)
})

step('A changed payment is corrected, and undo puts the entry back', async () => {
  const changed = ok(await call(me, 'PUT', '/api/sales/payments', { ...s.scope, id: payment, orderId: order.id, amount: 60, capturedAmount: 60, currencyCode: 'USD', allocations: [{ orderId: order.id, amount: 60, currencyCode: 'USD' }] }))
  await holds({ ...wanted, 1000: 11, 1100: 6 }, 'after the change')
  await s.undo(changed); await holds(wanted, 'after undo')
  const { items } = await get(`entries?kind=payment_in&pageSize=100`); expect(items.length === 5 && items.filter((entry) => entry.reverses).length === 2, `payment entries: ${items.map((entry) => `${entry.number} ${entry.type}`)}`)
})

step('A canceled invoice and a returned product are taken back', async () => {
  const id = await sale([{ quantity: 1, unitPriceNet: 30 }]); const invoice = await invoiceFor(id); await holds({ ...wanted, 1100: 30, 4000: -90 }, 'with the second invoice')
  ok(await billing('PUT', `invoices/${invoice}`, { cancel: true })); await holds(wanted, 'after canceling it')
  ok(await s.sendBack(order, 1)); const returned = await waitFor(async () => (await call(me, 'GET', `/api/sales/returns?orderId=${order.id}`)).body?.items?.[0])
  const { invoice: open } = ok(await billing('GET', `invoices/${order.invoice}`)).body
  expect(returned && Number(open.creditable) === 11, `creditable: ${open.creditable}`); ok(await billing('POST', 'credit-notes', { invoiceId: order.invoice }))
  Object.assign(wanted, { 1100: -11, 2200: -5, 4090: 10 }); await holds(wanted, 'after the credit note')
})

step('A bill for rent goes to a cost account, and the next one of that supplier follows', async () => {
  const landlord = ok(await buying('POST', 'suppliers', { name: `Rooms ${tag}` })).body.id
  const rent = async (billedOn) => ok(await buying('POST', 'bills', { supplierId: landlord, billedOn, lines: [{ name: 'Rent', quantity: 1, unitCost: 100 }] })).body.id
  rentBill = await rent(lastMonth); await holds({ ...wanted, 2000: -100, 6090: 100 }, 'before sorting'); expect((await get('overview')).unsorted.count === 1, 'nothing to sort out')
  const { lines, choices, started } = await get(`bills/${rentBill}`); rentLine = lines[0]; expect(started && rentLine.canChoose, JSON.stringify(lines))
  const target = choices.find((choice) => choice.number === '6010')
  ok(await books('PUT', `bills/${rentBill}`, { lines: [{ billLineId: rentLine.id, accountId: target.id }] })); await holds({ ...wanted, 2000: -100, 6010: 100 }, 'after sorting')
  refused(await books('PUT', `bills/${bill}`, { lines: [{ billLineId: (await get(`bills/${bill}`)).lines[0].id, accountId: target.id }] }), 409)
  refused(await books('PUT', `bills/${rentBill}`, { lines: [{ billLineId: rentLine.id, accountId: (await account('1000')).id }] }), 422)
  await rent(today); Object.assign(wanted, { 2000: -200, 6010: 200 }); await holds(wanted, 'with the next bill')
})

step('Entries by hand must add up, and can be reversed once', async () => {
  const [bank, owner] = [await account('1000'), await account('3000')]
  const entry = (credit, extra = {}) => books('POST', 'entries', { day: today, description: 'Money from the owner', lines: [{ accountId: bank.id, debit: 500 }, { accountId: owner.id, credit }], ...extra })
  refused(await entry(499), 400); refused(await entry(500, { day: monthStart(-3) }), 422, 'accounting start date'); refused(await books('POST', 'entries', { day: today, description: 'x', lines: [{ accountId: bank.id, debit: 0, credit: 0 }, { accountId: owner.id, credit: 0 }] }), 400)
  const id = ok(await entry(500)).body.id; await holds({ ...wanted, 1000: 517, 3000: -500 }, 'with the entry')
  const { entry: view } = await get(`entries/${id}`); expect(view.canReverse && view.lines.length === 2 && view.postedBy && !view.kind, JSON.stringify(view))
  const back = ok(await books('POST', `entries/${id}/reverse`, { day: today })).body.id; await holds(wanted, 'after reversing')
  refused(await books('POST', `entries/${id}/reverse`, { day: today }), 422); refused(await books('POST', `entries/${back}/reverse`, { day: today }), 422)
  const automatic = (await get('entries?kind=invoice')).items[0]; expect(!(await get(`entries/${automatic.id}`)).entry.canReverse && automatic.href, 'an automatic entry can be reversed'); refused(await books('POST', `entries/${automatic.id}/reverse`, { day: today }), 422)
  expect((await get('entries?kind=manual')).total === 2, 'manual filter'); expect((await get(`entries?search=${encodeURIComponent('Money from')}`)).total === 1, 'search')
})

step('A locked month takes no entries, and late changes move to the next open day', async () => {
  const { items } = await get('months'); expect(items.length === 3 && items.every((month) => !month.locked), JSON.stringify(items))
  const [now, last, first] = items; refused(await books('PUT', `months/${now.id}`, { locked: true }), 422, 'ended yet')
  ok(await books('PUT', `months/${last.id}`, { locked: true })); expect((await get('months')).items.filter((month) => month.locked).length === 2, 'the month before is still open')
  const [bank, owner] = [await account('1000'), await account('3000')]
  refused(await books('POST', 'entries', { day: lastMonth, description: 'Late', lines: [{ accountId: bank.id, debit: 1 }, { accountId: owner.id, credit: 1 }] }), 422, 'period is closed')
  ok(await buying('PUT', `bills/${rentBill}`, { supplierId: ok(await buying('GET', `bills/${rentBill}`)).body.supplierId, billedOn: lastMonth, lines: [{ id: rentLine.id, name: 'Rent', quantity: 1, unitCost: 120 }] }))
  Object.assign(wanted, { 2000: -220, 6010: 220 }); await holds(wanted, 'after the late change')
  const pl = sheet((await get(`profit-and-loss?from=${last.from}&to=${last.to}`)).rows); same(pl.net[0], -100, 'the locked month changed')
  const [newest] = (await get('entries?kind=bill')).items; expect(newest.day === now.from && newest.documentDay === lastMonth, JSON.stringify(newest))
  ok(await books('PUT', `months/${first.id}`, { locked: false })); expect((await get('months')).items.every((month) => !month.locked), 'still locked')
})

step('Bank lines find their entry, and the rest can be recorded, matched by hand or left out', async () => {
  const bank = await account('1000'); const fees = await account('6900')
  const lines = [{ day: today, amount: 66, description: 'Garden Bistro' }, { day: today, amount: -49, description: 'Mill' }, { day: today, amount: -2.5, description: 'Monthly fee' }, { day: today, amount: -2.5, description: 'Monthly fee' }, { day: monthStart(-4), amount: 5, description: 'Too old' }]
  ok(await books('POST', 'bank', { accountId: bank.id, lines })); ok(await books('POST', 'bank', { accountId: bank.id, lines }))
  const list = async (status) => get(`bank/lines?accountId=${bank.id}&status=${status}`)
  let open = await list('open'); const matched = await list('matched')
  expect(open.total === 2 && matched.total === 2 && matched.items.every((line) => line.matches.length === 1 && line.description !== ''), `open ${open.total}, matched ${matched.total}`)
  same(open.summary.books, 17, 'books'); same(open.summary.notInBooks, -5, 'not in the books'); same(open.summary.bank, 12, 'bank')
  const { rows: [raw] } = await db.query('select description from accounting_bank_lines where account_id = $1 limit 1', [bank.id]); expect(!/Garden|Mill|fee/.test(raw.description), 'the text is readable in the database')
  const change = (id, body) => books('PUT', `bank/lines/${id}`, body)
  ok(await change(open.items[0].id, { action: 'record', accountId: fees.id, description: 'Bank fee' })); ok(await change(open.items[1].id, { action: 'ignore' }))
  await holds({ ...wanted, 1000: 14.5, 6900: 2.5 }, 'after the fee'); refused(await change(open.items[0].id, { action: 'ignore' }), 409)
  ok(await change(open.items[1].id, { action: 'reopen' })); ok(await change(open.items[0].id, { action: 'reopen' })); await holds(wanted, 'after taking the fee back')
  const paid = matched.items.find((line) => Number(line.amount) === 66); ok(await change(paid.id, { action: 'reopen' })); open = await list('open')
  const again = open.items.find((line) => line.id === paid.id); expect(again.suggestions.length === 1, `suggestions: ${JSON.stringify(again.suggestions)}`)
  refused(await change(open.items.find((line) => Number(line.amount) === -2.5).id, { action: 'match', entryLineIds: [again.suggestions[0].id] }), 422, 'equal the amount')
  const { items: found } = await get(`bank/lines/${paid.id}?search=payment`); expect(found.some((entry) => entry.id === again.suggestions[0].id), 'search does not find it')
  ok(await change(paid.id, { action: 'match', entryLineIds: [again.suggestions[0].id] })); expect((await list('matched')).total === 2, 'not matched')
  ok(await books('DELETE', 'bank', { accountId: bank.id })); expect((await list('open')).total === 0, 'open lines are still there')
})

step('Taking back a matched payment frees its bank line', async () => {
  const bank = await account('1000'); const list = async (status) => (await get(`bank/lines?accountId=${bank.id}&status=${status}`)).total
  const { payments } = ok(await buying('GET', `bills/${bill}`)).body; const removed = ok(await buying('DELETE', `bills/${bill}/payments`, { paymentId: payments[0].id }))
  await holds({ ...wanted, 1000: 66, 2000: -269 }, 'without the payment'); expect(await list('open') === 1, 'the bank line is still matched')
  await s.undo(removed); await holds(wanted, 'with the payment again')
})

step('The statements agree with each other', async () => {
  const pl = sheet((await get(`profit-and-loss?${year}`)).rows); same(pl.incomeTotal[0], 50, 'income'); same(pl.gross[0], 41, 'gross'); same(pl.net[0], -179, 'profit')
  const months = await get(`profit-and-loss?${year}&compare=months`); expect(months.columns.length === 4, `${months.columns.length} columns`); const net = sheet(months.rows).net.map(Number); same(net.slice(0, 3).reduce((a, b) => a + b, 0), net[3], 'months add up')
  for (const compare of ['before', 'year']) expect((await get(`profit-and-loss?${year}&compare=${compare}`)).columns.length === 2, compare)
  const bs = sheet((await get(`balance-sheet?day=${today}&compare=true`)).rows); same(bs.assetTotal[0], Number(bs.balance[0]), 'both sides'); same(bs.thisYear?.[0] ?? 0, today.slice(0, 4) === start.slice(0, 4) ? -179 : Number(bs.thisYear?.[0] ?? 0), 'profit in the balance sheet')
  const tb = await get(`trial-balance?${year}`); const total = tb.rows.at(-1).values; same(total[0], 0, 'before'); same(total[3], 0, 'after'); same(total[1], Number(total[2]), 'debit and credit')
  const bank = await account('1000'); const ledger = await get(`accounts/${bank.id}/lines?${year}`); same(ledger.closing, 17, 'closing'); same(ledger.items.at(-1).balance, 17, 'the last balance'); expect(ledger.total === ledger.items.length, 'lines')
  const paged = await get(`accounts/${bank.id}/lines?${year}&page=2&pageSize=3`); expect(paged.items[0].id === ledger.items[3].id && paged.items[0].balance === ledger.items[3].balance, 'the second page is wrong')
})

step('The tax report splits tax by rate and agrees with the books', async () => {
  const report = await get(`tax?${year}`); const rows = sheet(report.rows)
  same(rows['sales:10'][0], 50, 'sales at 10%'); same(rows['sales:10'][1], 5, 'tax at 10%'); same(rows.salesTotal[1], 5, 'tax on sales'); same(rows['purchases:10'][1], 4, 'tax on purchases'); same(rows.due[1], 1, 'to pay')
  expect(!rows['sales:rest'] && !rows['purchases:rest'], `unexplained: ${JSON.stringify(rows)}`)
  const list = await get(`tax?${year}&by=document`); expect(list.rows.filter((row) => row.look === 'line').every((row) => row.href && row.day), 'a document has no link')
})

step('Every statement can be downloaded', async () => {
  for (const path of [`profit-and-loss?${year}`, `balance-sheet?day=${today}`, `trial-balance?${year}`, `tax?${year}&by=document`]) {
    const answer = ok(await books('GET', `${path}&format=csv`)); expect(/csv/.test(answer.headers.get('content-type')) && answer.body.split('\r\n').length > 4, path)
  }
})

step('An order in another currency uses the rate of the day, and what is left over is an exchange difference', async () => {
  const euro = await call(me, 'GET', '/api/currencies/currencies?pageSize=100'); if (!euro.body.items.some((currency) => currency.code === 'EUR' && (currency.organizationId ?? currency.organization_id) === me.organizationId)) ok(await call(me, 'POST', '/api/currencies/currencies', { ...s.scope, code: 'EUR', name: 'Euro', symbol: '€', decimalPlaces: 2 }))
  const id = await sale([{ quantity: 1, unitPriceNet: 100, currencyCode: 'EUR' }], { currencyCode: 'EUR' }); await invoiceFor(id)
  const { problems } = await get('overview'); expect(problems.total === 1 && problems.items[0].code === 'no_rate' && problems.items[0].values.currency === 'EUR', JSON.stringify(problems)); await holds(wanted, 'without a rate')
  const rate = (value, day) => db.query(`insert into exchange_rates (id, organization_id, tenant_id, from_currency_code, to_currency_code, rate, date, source, is_active, created_at, updated_at) values (gen_random_uuid(), $1, $2, 'EUR', 'USD', $3, $4, 'test', true, now(), now())`, [me.organizationId, me.tenantId, value, day])
  await rate(1.1, lastMonth); await db.query(`update accounting_postings set checked_at = now() - interval '5 minutes' where organization_id = $1`, [me.organizationId])
  await holds({ ...wanted, 1100: 99, 4000: -170 }, 'with a rate')
  await rate(1.2, today); ok(await s.pay(id, 100, { currencyCode: 'EUR' })); await holds({ ...wanted, 1000: 137, 4000: -170, 6920: -10 }, 'after the payment')
  Object.assign(wanted, { 1000: 137, 4000: -170, 6920: -10 }); const { checks } = await get('overview'); expect(checks.every((check) => check.ok), JSON.stringify(checks))
})

step('Goods without a cost are shown as a problem until they have one', async () => {
  const free = await s.product('Costless'); await s.post('/api/wms/inventory/receive', { ...s.scope, warehouseId: free.warehouse, locationId: free.shelves[0], catalogVariantId: free.variant, quantity: 4, referenceType: 'po', referenceId: randomUUID(), performedBy: me.userId })
  const { problems } = await get('overview'); expect(problems.items.some((problem) => problem.code === 'no_cost' && problem.values.products.includes('Costless')), JSON.stringify(problems))
  ok(await buying('POST', `costs/${free.variant}`, { unitCost: 3 })); await db.query(`update accounting_postings set checked_at = now() - interval '5 minutes' where organization_id = $1`, [me.organizationId])
  Object.assign(wanted, { 1200: 48, 3900: -12 }); await holds(wanted, 'with a cost'); expect((await get('overview')).problems.total === 0, 'the problem is still there')
})

step('A later start day leaves earlier documents to the opening balances', async () => {
  const { settings, roles, banks } = await get('settings'); expect(roles.length === 16 && banks.length === 2 && roles.every((entry) => entry.choices.some((choice) => choice.id === settings.accounts[entry.role])), 'a role has no choices')
  const save = (changes) => books('PUT', 'settings', { startDay: settings.startDay, yearStartMonth: settings.yearStartMonth, accounts: settings.accounts, methodAccounts: settings.methodAccounts, ...changes })
  refused(await save({ accounts: { ...settings.accounts, sales: settings.accounts.bank } }), 422, 'can’t be used')
  ok(await save({ startDay: monthStart(0) })); await holds({ ...wanted, 2000: -100, 6010: 100 }, 'the old bill is gone')
  const { lines, exists, balanceId } = await get('opening'); expect(!exists, 'an opening entry exists'); const owed = lines.find((line) => line.accountId === settings.accounts.payable); expect(owed?.side === 'credit' && Number(owed.amount) === 120, JSON.stringify(lines))
  const sum = lines.reduce((total, line) => total + (line.side === 'debit' ? 1 : -1) * Number(line.amount), 0)
  ok(await books('POST', 'entries', { day: monthStart(0), description: 'Opening balances', opening: true, lines: [...lines.map((line) => ({ accountId: line.accountId, [line.side]: line.amount })), { accountId: balanceId, [sum > 0 ? 'credit' : 'debit']: Math.abs(sum) }] }))
  const overview = await get('overview'); expect(overview.hasOpening && overview.checks.every((check) => check.ok), JSON.stringify(overview.checks))
})

step('Another company sees none of it', async () => {
  const entry = (await get('entries')).items[0]; const theirs = at('accounting', other)
  for (const answer of [await theirs('GET', `entries/${entry.id}`), await theirs('GET', `bills/${bill}`), await theirs('GET', `accounts/${(await account('1000')).id}/lines`)]) expect([404, 422].includes(answer.status), show(answer))
  refused(await at('accounting', worker)('GET', 'entries'), 403)
})

let passed = 0
for (const [name, run] of Object.entries(steps)) {
  try { await run(); passed += 1; console.log(`PASS ${name}`) } catch (error) { console.log(`FAIL ${name}\n     ${String(error.message).slice(0, 900)}`); if (process.argv.includes('--stop')) break }
}
console.log(`${passed} of ${Object.keys(steps).length} passed`)
await db.end(); process.exit(passed === Object.keys(steps).length ? 0 : 1)
