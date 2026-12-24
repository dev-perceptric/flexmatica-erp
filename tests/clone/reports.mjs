// Checks the reports against numbers worked out by hand.
// Usage: node tests/clone/reports.mjs   (needs the app running, and DATABASE_URL)
// Set OTHER_EMAIL and OTHER_PASSWORD to an admin of a second company to check that companies stay separate.
// Every case sells on its own made-up day long ago, so orders of other checks never mix in.
import { randomInt } from 'node:crypto'
import pg from 'pg'
import { base, call, signIn } from './lib.mjs'
import { expect, ok, runCases, same, shop, show, tag } from './shop.mjs'

const me = await signIn('admin@acme.com')
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 4 })
const s = shop(me)
const HOUR = 3_600_000; const DAY = 24 * HOUR
const day = (shift = 0) => new Date(Date.now() + shift * DAY).toISOString().slice(0, 10)
const longAgo = () => Date.UTC(randomInt(1980, 2010), randomInt(12), randomInt(1, 28), 12)
const dayOf = (time) => new Date(time).toISOString().slice(0, 10)

const read = (name, query, session = me) => call(session, 'GET', `/api/reports/${name}?${new URLSearchParams(query)}`)
const report = async (name, query = {}) => ok(await read(name, query)).body
const during = (time, by, extra = {}) => ({ from: dayOf(time), to: dayOf(time), by, ...extra })
const figure = ({ figures }, key) => figures.find((entry) => entry.key === key)?.value
const rowOf = ({ rows }, name) => { const row = rows.find((entry) => entry.values.name?.includes(name) || entry.values.party?.includes(name)); expect(row, `no row for ${name}: ${JSON.stringify(rows).slice(0, 200)}`); return row.values }
const buying = (path, body) => call(me, 'POST', `/api/purchasing/${path}`, body)
const setCost = async (item, unitCost, at) => {
  ok(await buying(`costs/${item.variant}`, { unitCost }))
  if (at) await db.query('update purchasing_cost_entries set created_at = $2 where id = (select id from purchasing_cost_entries where variant_id = $1 order by created_at desc limit 1)', [item.variant, new Date(at)])
}
const sell = (item, quantity, time, extra = {}) => s.order(item, quantity, { placedAt: new Date(time).toISOString(), ...extra })
const addRate = (from, to, rate, time) => db.query(
  `insert into exchange_rates (id, organization_id, tenant_id, from_currency_code, to_currency_code, rate, date, source, is_active, created_at, updated_at) values (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, true, now(), now())`,
  [me.organizationId, me.tenantId, from, to, rate, new Date(time), `test-${tag}-${rate}`])
const supplier = async (name) => ok(await buying('suppliers', { name: `${name} ${tag}` })).body.id
const refused = (response, status) => expect(response.status === status, `wanted ${status}, got ${show(response)}`)

const cases = {
  'Sales count confirmed and shipped orders, and leave out drafts and canceled ones': async () => {
    const time = longAgo(); const item = await s.product('Rsales', { onHand: 50 })
    const [, , shipped, canceled] = await Promise.all([sell(item, 10, time), sell(item, 7, time, { confirm: false }), sell(item, 4, time, { confirm: false }), sell(item, 9, time)])
    ok(await s.ship(shipped, 4))
    ok(await call(me, 'PUT', '/api/sales/orders', { id: canceled.id, statusEntryId: await s.statusId('order', 'canceled') }))
    const result = await report('sales', during(time, 'date'))
    same(figure(result, 'net'), 70, 'sales'); same(figure(result, 'orders'), 2, 'orders'); same(figure(result, 'average'), 35, 'average order')
    expect(result.rows.length === 1 && result.rows[0].values.name === dayOf(time), JSON.stringify(result.rows))
  },
  'Dates, customers, products and channels all add up to the same total, with tax and delivery': async () => {
    const time = longAgo(); const [first, second] = await Promise.all([s.product('Rsum1'), s.product('Rsum2')])
    const customer = ok(await call(me, 'POST', '/api/customers/companies', { ...s.scope, displayName: `Reader ${tag}` })).body
    const line = (item, quantity, net) => ({ kind: 'product', productId: item.product, productVariantId: item.variant, name: 'Test', quantity, currencyCode: 'USD', unitPriceNet: net, unitPriceGross: net * 1.1, taxRate: 10 })
    const order = await sell(first, 1, time, { customerEntityId: customer.entityId ?? customer.id, lines: [line(first, 2, 10), line(second, 1, 30)] })
    await s.post('/api/sales/order-adjustments', { ...s.scope, orderId: order.id, scope: 'order', kind: 'shipping', label: 'Delivery', amountNet: 15, amountGross: 15, currencyCode: 'USD' })
    const [dates, customers, products, channels] = await Promise.all(['date', 'customer', 'product', 'channel'].map((by) => report('sales', during(time, by))))
    for (const [name, result] of Object.entries({ dates, customers, products, channels })) {
      same(figure(result, 'net'), 65, `${name}, total before tax`); same(figure(result, 'gross'), 70, `${name}, total with tax`)
      same(result.rows.reduce((sum, row) => sum + Number(row.values.net), 0), 65, `${name}, rows together`)
    }
    same(rowOf(products, `Rsum1-${tag}`).net, 20, 'first product'); same(rowOf(products, `Rsum1-${tag}`).quantity, 2, 'its quantity'); same(rowOf(products, 'Shipping, fees and order discounts').net, 15, 'delivery')
    same(rowOf(customers, `Reader ${tag}`).tax, 5, 'tax of the customer')
    expect(customers.rows[0].href?.includes('/companies-v2/'), JSON.stringify(customers.rows[0]))
  },
  'Returns lower the sales, and a long period shows months without sales as zero': async () => {
    const time = longAgo(); const item = await s.product('Rreturn', { onHand: 20 })
    const order = await sell(item, 10, time); ok(await s.ship(order, 10)); ok(await s.sendBack(order, 4))
    const products = await report('sales', during(time, 'product')); same(rowOf(products, 'Rreturn').quantity, 6, 'quantity'); same(rowOf(products, 'Rreturn').net, 30, 'sales'); expect(products.rows.length === 1, JSON.stringify(products.rows))
    const months = await report('sales', { from: dayOf(time - 60 * DAY), to: dayOf(time + 60 * DAY), by: 'date' })
    expect(months.columns[0].kind === 'month' && months.rows.length >= 4 && months.rows.some((row) => Number(row.values.net) === 0), JSON.stringify(months.rows))
    same(months.rows.find((row) => row.id === dayOf(time).slice(0, 7)).values.net >= 30 ? 1 : 0, 1, 'the month of the order')
  },
  'An order placed late in the evening counts on the day of the reader': async () => {
    const time = longAgo() + 14 * HOUR // Two at night in London is still the evening before in New York.
    await sell(await s.product('Rzone'), 3, time)
    const [london, newYork] = await Promise.all([report('sales', during(time, 'date')), report('sales', during(time - DAY, 'date', { tz: 'America/New_York' }))])
    same(figure(london, 'net'), 15, 'the day in London'); same(figure(newYork, 'net'), 15, 'the day in New York')
    same(figure(await report('sales', during(time, 'date', { tz: 'America/New_York' })), 'net'), 0, 'the day after in New York')
  },
  'Orders in another currency use the rate of that day, and orders without a rate are named': async () => {
    const time = longAgo(); const item = await s.product('Rrate')
    const line = (currencyCode) => ({ currencyCode, lines: [{ kind: 'product', productId: item.product, productVariantId: item.variant, name: 'Test', quantity: 1, currencyCode, unitPriceNet: 100, unitPriceGross: 100, taxRate: 0 }] })
    await addRate('EUR', 'USD', 1.5, time - DAY); await addRate('EUR', 'USD', 9, time + 2 * HOUR); await addRate('USD', 'PLN', 4, time - DAY)
    await Promise.all([sell(item, 1, time, line('EUR')), sell(item, 1, time, line('PLN')), sell(item, 1, time, line('ZMW'))])
    const result = await report('sales', during(time, 'date'))
    same(figure(result, 'net'), 175, 'sales in dollars'); same(figure(result, 'orders'), 2, 'orders counted')
    expect(result.notes.length === 1 && result.notes[0].text.includes('1 orders') && result.currency === 'USD', JSON.stringify(result.notes))
  },
  'Profit uses the average cost on the day of the order': async () => {
    const time = longAgo(); const item = await s.product('Rcost')
    await setCost(item, 2, time - 10 * DAY); await setCost(item, 3, time + 10 * DAY)
    await Promise.all([sell(item, 10, time), sell(item, 10, time + 12 * DAY), sell(item, 10, time - 12 * DAY)])
    const profit = async (at) => { const result = await report('profit', during(at, 'product')); return rowOf(result, 'Rcost') }
    const [now, later, before] = await Promise.all([profit(time), profit(time + 12 * DAY), profit(time - 12 * DAY)])
    same(now.cost, 20, 'cost that day'); same(now.profit, 30, 'profit that day'); same(now.margin, 0.6, 'margin'); same(later.cost, 30, 'cost after it went up'); same(before.cost, 20, 'cost before the first one was known')
  },
  'Products without a cost are left out of the profit and named': async () => {
    const time = longAgo(); const [known, unknown] = await Promise.all([s.product('Rknown'), s.product('Runknown')])
    await setCost(known, 1); await Promise.all([sell(known, 10, time), sell(unknown, 4, time)])
    const [dates, products] = await Promise.all([report('profit', during(time, 'date')), report('profit', during(time, 'product'))])
    same(figure(dates, 'net'), 70, 'sales'); same(figure(dates, 'uncosted'), 20, 'sales without a cost'); same(figure(dates, 'profit'), 40, 'profit'); same(figure(dates, 'margin'), 0.8, 'margin')
    expect(rowOf(products, 'Runknown').profit === null && dates.notes.some((note) => note.link.href === '/backend/product-costs'), JSON.stringify(products.rows))
  },
  'Returned goods that are damaged still count as a cost': async () => {
    const time = longAgo(); const item = await s.product('Rdamage', { onHand: 20 }); await setCost(item, 2)
    const order = await sell(item, 10, time); ok(await s.ship(order, 10)); ok(await s.sendBack(order, 4))
    const waiting = rowOf(await report('profit', during(time, 'product')), 'Rdamage'); same(waiting.cost, 12, 'cost before the check'); same(waiting.net, 30, 'sales')
    const found = ok(await call(me, 'GET', `/api/stock_shipping/returns?orderId=${order.id}`)).body.items[0]
    ok(await call(me, 'POST', '/api/stock_shipping/returns', { returnId: found.id, lines: [{ returnLineId: found.lines[0].id, restocked: '3' }] }))
    const checked = rowOf(await report('profit', during(time, 'product')), 'Rdamage'); same(checked.cost, 14, 'cost with one damaged'); same(checked.profit, 16, 'profit')
  },
  'Stock value is what is on the shelves times the average cost, by product and by warehouse': async () => {
    const [item, free] = await Promise.all([s.product('Rvalue', { onHand: 7 }), s.product('Rfree', { onHand: 3 })]); await setCost(item, 2.5)
    const [products, warehouses] = await Promise.all([report('stock-value', { by: 'product' }), report('stock-value', { by: 'warehouse' })])
    const csv = await (await fetch(`${base}/api/reports/stock-value?by=product&format=csv`, { headers: { authorization: `Bearer ${me.token}` } })).text()
    const lineOf = (name) => csv.split('\r\n').find((row) => row.includes(name))
    expect(lineOf(`Rvalue-${tag}`)?.endsWith(',7,2.5,17.5') && lineOf(`Rfree-${tag}`)?.endsWith(',3,,'), `${lineOf(`Rvalue-${tag}`)} / ${lineOf(`Rfree-${tag}`)}`)
    same(rowOf(warehouses, `Rvalue-${tag}`).value, 17.5, 'warehouse'); same(rowOf(warehouses, `Rfree-${tag}`).uncosted, 1, 'products without a cost')
    expect(products.notes.length === 1 && Number(figure(products, 'value')) >= 17.5, JSON.stringify(products.figures))
  },
  'Low stock shows what is short, and counts what is on the way': async () => {
    const profile = (item, reorderPoint, safetyStock) => s.post('/api/wms/inventory-profiles', { ...s.scope, catalogProductId: item.product, catalogVariantId: item.variant, defaultUom: 'pcs', trackLot: false, trackExpiration: false, defaultStrategy: 'fifo', reorderPoint, safetyStock })
    const [low, gone, plenty] = await Promise.all([s.product('Rlow', { onHand: 5 }), s.product('Rgone'), s.product('Rplenty', { onHand: 30 })])
    await Promise.all([profile(low, 10, 6), profile(gone, 4, 1), profile(plenty, 10, 2)])
    const first = await report('low-stock'); same(rowOf(first, `Rlow-${tag}`).short, 5, 'short'); expect(rowOf(first, `Rlow-${tag}`).status === 'Below safety stock' && rowOf(first, `Rgone-${tag}`).status === 'Out of stock', JSON.stringify(rowOf(first, `Rlow-${tag}`)))
    expect(!first.rows.some((row) => row.values.name.includes(`Rplenty-${tag}`)), 'a product with plenty is listed')
    const order = ok(await buying('orders', { supplierId: await supplier('Rsupply'), lines: [{ variantId: low.variant, quantity: 8, unitCost: 1 }] })).body.id
    same(rowOf(await report('low-stock'), `Rlow-${tag}`).incoming, 0, 'a draft is not on the way'); ok(await buying(`orders/${order}/status`, { step: 'place' }))
    const row = rowOf(await report('low-stock'), `Rlow-${tag}`); same(row.incoming, 8, 'on the way'); same(row.short, 0, 'short after ordering'); expect(row.status === 'Covered by open orders', row.status)
  },
  'Money owed to you sorts unpaid invoices by how late they are': async () => {
    const item = await s.product('Rowed'); const customer = ok(await call(me, 'POST', '/api/customers/companies', { ...s.scope, displayName: `Debtor ${tag}` })).body
    const invoice = async (quantity, dueDate) => {
      const order = await s.order(item, quantity, { customerEntityId: customer.entityId ?? customer.id }); const { id } = ok(await call(me, 'POST', '/api/invoicing/invoices', { orderId: order.id })).body
      ok(await call(me, 'PUT', `/api/invoicing/invoices/${id}`, { dueDate })); return { id, order }
    }
    const [late] = await Promise.all([invoice(20, day(-40)), invoice(6, day(5)), invoice(2, day(-1))]); ok(await s.pay(late.order.id, 30))
    const [parties, documents] = await Promise.all([report('accounts-receivable', { by: 'party' }), report('accounts-receivable', { by: 'document' })])
    const row = rowOf(parties, `Debtor ${tag}`); same(row.upTo60, 70, '31 to 60 days'); same(row.notDue, 30, 'not due'); same(row.upTo30, 10, '1 to 30 days'); same(row.total, 110, 'total')
    const found = documents.rows.find((entry) => entry.id === late.id); same(found.values.late, 40, 'days late'); same(found.values.total, 70, 'left to pay')
    same(figure(parties, 'total'), figure(documents, 'total'), 'both views have the same total')
  },
  'Money you owe does the same for supplier bills': async () => {
    const supplierId = await supplier('Rowing'); const bill = async (unitCost, billedOn, dueOn) => ok(await buying('bills', { supplierId, billedOn, dueOn, lines: [{ name: 'Rent', quantity: 1, unitCost }] })).body.id
    const old = await bill(100, day(-130), day(-100)); await bill(50, day(-1), day(3)); ok(await buying(`bills/${old}/payments`, { amount: 25, paidOn: day() }))
    const row = rowOf(await report('accounts-payable', { by: 'party' }), `Rowing ${tag}`); same(row.older, 75, 'more than 90 days'); same(row.notDue, 50, 'not due'); same(row.total, 125, 'total')
    const documents = await report('accounts-payable', { by: 'document' }); same(documents.rows.find((entry) => entry.id === old).values.late, 100, 'days late')
  },
  'The CSV file is safe to open in a spreadsheet': async () => {
    const time = longAgo(); const item = await s.product('Rcsv'); await s.post('/api/catalog/products', { ...s.scope, title: `unused ${tag}`, sku: `unused-${tag}`, productType: 'simple', description: 'A made-up product used to check that the file of a report is safe to open.' })
    await db.query('update catalog_products set title = $2 where id = $1', [item.product, `=1+1, "Rcsv" ${tag}`]); await sell(item, 2, time)
    const response = await fetch(`${base}/api/reports/sales?${new URLSearchParams({ ...during(time, 'product'), format: 'csv' })}`, { headers: { authorization: `Bearer ${me.token}` } }); const file = await response.text()
    expect(response.headers.get('content-disposition').includes(`sales-${day()}.csv`), 'no file name'); expect(file.includes(`"'=1+1, ""Rcsv"" ${tag}, One"`) && file.includes('Net sales (excl. tax) (USD)'), file.slice(0, 300))
  },
  'People see only the reports their role allows, also on the home page': async () => {
    const [clerk, seller, buyer] = await Promise.all([s.staff('Rclerk', ['sales.*']), s.staff('Rseller', ['reports.sales.view']), s.staff('Rbuyer', ['reports.stock.view', 'approvals.*'])])
    const period = during(Date.now(), 'date')
    for (const name of ['sales', 'profit']) refused(await read(name, period, clerk), 403)
    for (const name of ['stock-value', 'low-stock', 'accounts-receivable', 'accounts-payable']) refused(await read(name, {}, seller), 403)
    refused(await read('profit', period, seller), 403); const sales = ok(await read('sales', period, seller)).body; expect(!JSON.stringify(sales).match(/cost|profit/i), 'the sales report shows costs')
    const attention = async (session) => ok(await read('attention', {}, session)).body.items.map((item) => item.id).sort().join()
    expect(await attention(clerk) === '' && await attention(buyer) === 'approvals,lowStock' && await attention(me) === 'approvals,billsDue,lowStock,overdueInvoices', `${await attention(clerk)} / ${await attention(buyer)} / ${await attention(me)}`)
    expect((await call({ ...me, token: 'nobody' }, 'GET', '/api/reports/attention')).status === 401, 'open to everyone')
  },
  'The home page counts the same things the reports show': async () => {
    const [{ items }, stock, bills] = await Promise.all([report('attention'), report('low-stock'), report('accounts-payable', { by: 'document' })]); const count = (id) => items.find((item) => item.id === id).count
    const close = (found, wanted, label) => expect(Math.abs(found - wanted) <= 2, `${label}: ${found} and ${wanted}`)
    close(count('lowStock'), stock.total, 'low stock'); close(count('billsDue'), bills.rows.filter((row) => row.values.dueOn <= day(7)).length, 'bills due')
  },
  'Another company sees none of it': async () => {
    if (!process.env.OTHER_EMAIL) return
    const other = await signIn(process.env.OTHER_EMAIL, process.env.OTHER_PASSWORD); const time = longAgo(); await sell(await s.product('Rother', { onHand: 9 }), 5, time)
    same(figure(await report('sales', during(time, 'date')), 'net'), 25, 'our own sales')
    const theirs = await Promise.all([['sales', during(time, 'product')], ['profit', during(time, 'customer')], ['stock-value', {}], ['low-stock', {}], ['accounts-receivable', {}], ['accounts-payable', {}]].map(([name, query]) => read(name, query, other)))
    for (const response of theirs) expect([200, 422].includes(response.status) && !JSON.stringify(response.body).includes(tag), show(response))
  },
  'Periods and time zones that make no sense are refused': async () => {
    for (const query of [{ from: '2026-02-01', to: '2026-01-01' }, { from: '1990-01-01', to: '2026-01-01' }, { from: 'soon', to: '2026-01-01' }, { from: '2026-01-01', to: '2026-01-02', tz: "x'; drop table" }, { from: '2026-01-01', to: '2026-01-02', by: 'secrets' }, {}]) refused(await read('sales', query), 400)
  },
}
await runCases(cases, { atOnce: 5, done: () => db.end() })
