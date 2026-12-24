// Checks that goods customers send back go on the shelf again, once. Each case uses its own product and order.
// Usage: node tests/clone/returns.mjs   (needs the app running with its queue workers, and DATABASE_URL)
// Set OTHER_EMAIL and OTHER_PASSWORD to an admin of a second company to check that companies stay separate.
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { call, idOf, signIn } from './lib.mjs'
import { expect, ok, operationOf, runCases, shop, show, tag } from './shop.mjs'

const me = await signIn('admin@acme.com')
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 4 })
const s = shop(me)
const URL = '/api/stock_shipping/returns'
const goodsOf = async (orderId, session = me) => (await call(session, 'GET', `${URL}?orderId=${orderId}`)).body.items
const returnId = (response) => response.body.returnId ?? idOf(response.body)

/** An order of 12 that shipped, with `back` of them returned. */
async function returned(name, back, { onHand = 100, lots = 1 } = {}) {
  const item = await s.product(name, { onHand, lots })
  const order = await s.order(item, 12)
  await s.settles(item, onHand, 12, 'after confirming')
  const shipment = ok(await s.ship(order, 12)).body
  await s.settles(item, onHand - 12, 0, 'after shipping')
  const sent = ok(await s.sendBack(order, back))
  await s.settles(item, onHand - 12, 0, 'after the return, before the check')
  const [goods] = await goodsOf(order.id)
  expect(goods && !goods.checked && goods.lines[0].returned === String(back), `waiting goods: ${JSON.stringify(goods)}`)
  return { item, order, goods, sent, shipmentId: shipment.shipmentId ?? idOf(shipment), start: onHand - 12 }
}
const check = (goods, restocked, session = me) => call(session, 'POST', URL, { returnId: goods.id, lines: [{ returnLineId: goods.lines[0].id, restocked: String(restocked) }] })
const reopen = (goods, session = me) => call(session, 'DELETE', URL, { returnId: goods.id })

const cases = {
  'Good items go back on the shelf and the rest is written off': async () => {
    const { item, order, goods, start } = await returned('r-part', 5)
    ok(await check(goods, 3)); await s.settles(item, start + 3, 0, 'after the check')
    const [saved] = await goodsOf(order.id)
    expect(saved.checked && saved.lines[0].restocked === '3', JSON.stringify(saved))
  },
  'Nothing good enough leaves stock alone': async () => {
    const { item, goods, start } = await returned('r-none', 2)
    ok(await check(goods, 0)); await s.settles(item, start, 0, 'after the check')
  },
  'A return counts once, even with five clicks': async () => {
    const { item, goods, start } = await returned('r-race', 4)
    const tries = await Promise.all(Array.from({ length: 5 }, () => check(goods, 4)))
    expect(tries.filter((one) => one.ok).length === 1 && tries.filter((one) => !one.ok).every((one) => one.status === 422), tries.map(show).join(' | '))
    await s.settles(item, start + 4, 0, 'after five clicks')
  },
  'More than was returned is refused': async () => {
    const { item, goods, start } = await returned('r-more', 2)
    for (const wrong of [3, -1, 'x']) expect([400, 422].includes((await check(goods, wrong)).status), `${wrong} was accepted`)
    const strange = await call(me, 'POST', URL, { returnId: goods.id, lines: [{ returnLineId: randomUUID(), restocked: '1' }] })
    expect(strange.status === 422, show(strange))
    const twice = await call(me, 'POST', URL, { returnId: goods.id, lines: [1, 2].map(() => ({ returnLineId: goods.lines[0].id, restocked: '1' })) })
    expect(twice.status === 422, show(twice)); await s.settles(item, start, 0, 'after the refusals')
  },
  'Checking again moves stock both ways': async () => {
    const { item, goods, start } = await returned('r-again', 5)
    ok(await check(goods, 5)); await s.settles(item, start + 5, 0, 'after the first check')
    ok(await reopen(goods)); await s.settles(item, start, 0, 'after reopening')
    ok(await check(goods, 2)); await s.settles(item, start + 2, 0, 'after the second check')
    expect((await reopen(goods)).ok && (await reopen(goods)).status === 422, 'reopened twice')
  },
  'A check can be undone and redone': async () => {
    const { item, goods, start } = await returned('r-undo', 5)
    const saved = ok(await check(goods, 5)); await s.settles(item, start + 5, 0, 'after the check')
    await s.undo(saved); await s.settles(item, start, 0, 'after undo')
    ok(await call(me, 'POST', '/api/audit_logs/audit-logs/actions/redo', { logId: operationOf(saved).id })); await s.settles(item, start + 5, 0, 'after redo')
    const reopened = ok(await reopen(goods)); await s.settles(item, start, 0, 'after reopening')
    await s.undo(reopened); await s.settles(item, start + 5, 0, 'after undoing the reopening')
  },
  'Goods go back to the shelf they came from': async () => {
    const { item, goods } = await returned('r-shelf', 12, { onHand: 18, lots: 3 })
    ok(await check(goods, 12)); await s.settles(item, 18, 0, 'after the check')
    const { rows } = await db.query('select quantity_on_hand::float as n from wms_inventory_balances where catalog_variant_id = $1', [item.variant])
    expect(rows.length === 3 && rows.every((row) => row.n === 6), JSON.stringify(rows))
  },
  'Two returns of one order each go back to their own shelf': async () => {
    const { item, order, goods } = await returned('r-halves', 6, { onHand: 18, lots: 3 })
    ok(await check(goods, 6)); await s.settles(item, 12, 0, 'after the first check')
    ok(await s.sendBack(order, 6)); const second = (await goodsOf(order.id)).find((entry) => !entry.checked)
    ok(await check(second, 6)); await s.settles(item, 18, 0, 'after the second check')
    const { rows } = await db.query('select quantity_on_hand::float as n from wms_inventory_balances where catalog_variant_id = $1', [item.variant])
    expect(rows.length === 3 && rows.every((row) => row.n === 6), JSON.stringify(rows))
  },
  'Goods that never left can’t be put back': async () => {
    const item = await s.product('r-packed', { onHand: 20 }); const order = await s.order(item, 12); await s.settles(item, 20, 12, 'after confirming')
    ok(await s.ship(order, 12, { statusEntryId: await s.statusId('shipment', 'packed') })); ok(await s.sendBack(order, 5))
    const [goods] = await goodsOf(order.id); const refused = await check(goods, 5)
    expect(refused.status === 422 && /never shipped/.test(refused.body.error), show(refused)); ok(await check(goods, 0))
    expect((await s.stock(item)).onHand === 20, 'stock changed')
  },
  'Goods that were sold again cannot be taken back out': async () => {
    const { item, goods } = await returned('r-sold', 12, { onHand: 12 })
    ok(await check(goods, 12)); await s.settles(item, 12, 0, 'after the check')
    const next = await s.order(item, 12); await s.settles(item, 12, 12, 'held for the next order')
    ok(await s.ship(next, 12)); await s.settles(item, 0, 0, 'after the next order')
    const refused = await reopen(goods)
    expect(refused.status === 422 && /sold/.test(refused.body.error), show(refused)); await s.settles(item, 0, 0, 'after the refusal')
    expect((await goodsOf(next.id)).length === 0, 'the next order shows a return')
  },
  'A checked return cannot be deleted or undone': async () => {
    const { item, order, goods, sent, start } = await returned('r-lock', 5)
    ok(await check(goods, 5))
    const refused = await call(me, 'DELETE', '/api/sales/returns', { ...s.scope, id: goods.id, orderId: order.id })
    expect(refused.status === 422, show(refused))
    expect(await s.undo(sent).then(() => false, () => true), 'the return was undone')
    await s.settles(item, start + 5, 0, 'after the refusals'); ok(await reopen(goods))
    ok(await call(me, 'DELETE', '/api/sales/returns', { ...s.scope, id: goods.id, orderId: order.id })); await s.settles(item, start, 0, 'after deleting')
  },
  'A shipment cannot come back twice': async () => {
    const { item, order, goods, shipmentId, start } = await returned('r-ship', 5)
    ok(await check(goods, 5))
    const removed = await s.remove(order, shipmentId)
    expect(removed.status >= 400 && removed.status < 500, `delete -> ${show(removed)}`)
    const lowered = await s.edit(order, shipmentId, { items: [{ orderLineId: order.line, quantity: 2 }] })
    expect(lowered.status >= 400 && lowered.status < 500, `lower -> ${show(lowered)}`)
    await s.settles(item, start + 5, 0, 'after the refusals')
  },
  'Products that are not counted need no check': async () => {
    const item = await s.product('r-free')
    const order = await s.order(item, 3, { confirm: false }); ok(await s.ship(order, 3)); ok(await s.sendBack(order, 1))
    expect((await goodsOf(order.id)).length === 0, 'it asks to check goods that are not in stock')
  },
  'An employee can check goods, a visitor cannot': async () => {
    const { item, goods, order, start } = await returned('r-who', 2)
    for (const [method, url, data] of [['GET', `${URL}?orderId=${order.id}`], ['POST', URL, { returnId: goods.id, lines: [] }], ['DELETE', URL, { returnId: goods.id }]]) {
      expect([401, 403].includes((await call(null, method, url, data)).status), `${method} is open to visitors`)
    }
    ok(await check(goods, 2, await signIn('employee@acme.com'))); await s.settles(item, start + 2, 0, 'after the employee checked')
  },
}

if (process.env.OTHER_EMAIL) {
  cases['Another company cannot see or check our returns'] = async () => {
    const other = await signIn(process.env.OTHER_EMAIL, process.env.OTHER_PASSWORD)
    const { item, goods, order, start } = await returned(`r-other`, 2)
    for (const tried of [await check(goods, 2, other), await reopen(goods, other), await call(other, 'GET', `${URL}?orderId=${order.id}`)]) expect([403, 404].includes(tried.status), show(tried))
    await s.settles(item, start, 0, 'after they tried')
  }
}

cases['Stock history adds up to the count'] = async () => {
  const { rows } = await db.query(`select b.catalog_variant_id, sum(b.quantity_on_hand)::float as counted,
      (select coalesce(sum(m.quantity),0)::float from wms_inventory_movements m where m.catalog_variant_id = b.catalog_variant_id and m.type in ('receipt','adjust')) as history
    from wms_inventory_balances b join catalog_product_variants v on v.id = b.catalog_variant_id where v.sku like $1 group by 1`, [`r-%-${tag}-1`])
  const off = rows.filter((row) => Math.abs(row.counted - row.history) > 1e-6)
  expect(rows.length > 5 && !off.length, `${rows.length} products, wrong: ${JSON.stringify(off)}`)
}

await runCases(cases, { alone: ['Stock history adds up to the count'], atOnce: 7, done: () => db.end() })
