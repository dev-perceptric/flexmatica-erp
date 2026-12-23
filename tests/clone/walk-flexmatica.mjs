// Clicks through the sign-in page, the menu, the setup steps, extra features, payments and a shared quote.
// Usage: node tests/clone/walk-flexmatica.mjs   (needs the app running, and DATABASE_URL)
// AUTH_TOKEN_SECRET is the one the app runs with. OTHER_EMAIL and OTHER_PASSWORD are an admin of a company that isn't set up yet.
import { createHmac, randomUUID } from 'node:crypto'
import pg from 'pg'
import { open } from './browser.mjs'
import { base, call, signIn } from './lib.mjs'
import { expect, ok, shop, tag } from './shop.mjs'

const me = await signIn('admin@acme.com'); const s = shop(me)
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 })
await call(me, 'PUT', '/api/flexmatica/parts', { part: 'resources', on: false })
const item = await s.product('Walkflex')
const customer = ok(await call(me, 'POST', '/api/customers/companies', { ...s.scope, displayName: `Harbor Cafe ${tag}`, primaryEmail: `harbor-${tag}@example.com` })).body
const quote = await s.post('/api/sales/quotes', { ...s.scope, currencyCode: 'USD', customerEntityId: customer.entityId ?? customer.id, lines: [
  { kind: 'product', productId: item.product, productVariantId: item.variant, name: 'Desk lamp', quantity: 3, currencyCode: 'USD', unitPriceNet: 20, unitPriceGross: 22, taxRate: 10 },
  { kind: 'product', productId: item.product, productVariantId: item.variant, name: 'A long name for a table that people can fold and take along', quantity: 12, currencyCode: 'USD', unitPriceNet: 149.5, unitPriceGross: 164.45, taxRate: 10 }] })
const token = randomUUID()
await db.query("update sales_quotes set acceptance_token = $2, status = 'sent', valid_until = now() + interval '5 days' where id = $1", [quote.quoteId ?? quote.id, createHmac('sha256', process.env.AUTH_TOKEN_SECRET).update(token).digest('hex')])
const order = await s.order(item, 2); ok(await s.pay(order.id, 10, { paymentReference: `Walk ${tag}` }))
const setup = process.env.OTHER_EMAIL ? { email: process.env.OTHER_EMAIL, password: process.env.OTHER_PASSWORD } : null
if (setup) await call(await signIn(setup.email, setup.password), 'PUT', '/api/flexmatica/setup', { hidden: false })

const [desk, guest, guestPhone, phone, fresh, freshPhone] = await Promise.all([
  open('flex'), open('flex-guest', { email: null }), open('flex-guest-phone', { email: null, phone: true }), open('flex-phone', { phone: true }), ...(setup ? [open('flex-new', setup), open('flex-new-phone', { ...setup, phone: true })] : []),
])
const { page } = desk
const sidebar = page.getByRole('complementary').first()
const fits = async (where) => { const { wide, room } = await where.evaluate(() => ({ wide: document.documentElement.scrollWidth, room: window.innerWidth })); expect(wide <= room + 1, `the page is ${wide} wide on a ${room} screen`) }

await guest.step('someone who is not signed in gets the sign-in page with our name', async () => {
  await guest.go('/'); await guest.page.waitForURL(/\/login/); await guest.page.getByRole('heading', { name: 'Flexmatica' }).waitFor()
  expect(!(await guest.page.locator('body').innerText()).includes('Open Mercato'), 'Open Mercato is on the page'); expect((await guest.page.title()).includes('Flexmatica'), await guest.page.title())
  await guest.page.getByText('Sales, purchasing, stock, invoices and reports in one place.').waitFor()
})
await desk.step('the menu starts with Home and ends with Settings, and has no AI button', async () => {
  await desk.go('/backend'); await page.getByRole('heading', { name: 'Home', level: 1 }).waitFor(); await sidebar.getByRole('link', { name: 'Purchase orders' }).waitFor()
  await desk.settled(); expect(await page.getByRole('button', { name: /\bAI\b/ }).count() === 0, 'an AI button shows'); expect(await page.getByRole('link', { name: 'Terms' }).count() === 0, 'the old footer shows')
  await sidebar.getByRole('link', { name: 'Settings' }).click(); await page.waitForURL(/backend\/settings/); await page.getByRole('link', { name: 'Extra features' }).first().waitFor()
})
await desk.step('turning on an extra feature adds it to the menu at once', async () => {
  await desk.go('/backend/config/features'); const toggle = page.getByRole('switch', { name: 'Resource planning' }); await toggle.click()
  await page.getByText('Resource planning is now in the menu.').waitFor(); expect(await toggle.isChecked(), 'the switch is off')
  await page.locator('a[href="/backend/resources/resources"]').first().waitFor(); await desk.shot('on'); await toggle.click(); await page.getByText('no longer in the menu').waitFor()
  await page.locator('a[href="/backend/resources/resources"]').first().waitFor({ state: 'detached' })
})
await desk.step('payments can be found, and open the order', async () => {
  await desk.go('/backend/payments'); await desk.settled(); await page.getByPlaceholder('Search by order, bill or supplier').fill(`Walk ${tag}`)
  const row = page.getByRole('row').filter({ hasText: `Walk ${tag}` }); await row.waitFor(); await desk.shot('found'); await row.click(); await page.waitForURL(new RegExp(order.id))
})
for (const [who, where] of [['', guest], [' on a phone', guestPhone]]) {
  await where.step(`the customer reads the quote${who}`, async () => { await where.go(`/quote/${token}`); await where.page.getByText('Desk lamp').first().waitFor(); await where.page.getByRole('button', { name: 'Accept this quote' }).waitFor(); await fits(where.page) })
}
await guest.step('the customer accepts it, and sees the order number', async () => {
  await guest.page.getByRole('button', { name: 'Accept this quote' }).click(); await guest.page.getByText(/Your order number is \S+/).waitFor(); expect(await guest.page.getByRole('button', { name: 'Accept this quote' }).count() === 0, 'it can be accepted twice')
})
guest.forgetProblems()
await guest.step('afterwards the link explains what happened', async () => { await guest.page.reload(); await guest.page.getByText('This link does not work anymore.').waitFor() })
guest.forgetProblems()
for (const [name, path] of [['Extra features', '/backend/config/features'], ['Payments', '/backend/payments']]) {
  await phone.step(`on a phone, ${name} fits`, async () => { await phone.go(path); await phone.page.getByRole('heading', { name }).first().waitFor(); await phone.settled(); await fits(phone.page) })
}
if (setup) {
  await fresh.step('a new company sees its first steps, and each one opens the right page', async () => {
    await fresh.go('/backend'); const list = fresh.page.getByRole('region', { name: 'Set up your company' }); await list.waitFor(); await fresh.settled(); await fresh.shot('steps')
    const links = await list.getByRole('link').evaluateAll((all) => all.map((link) => link.getAttribute('href'))); expect(links.length === 7, `${links.length} links instead of six steps and a button`)
    for (const link of links) { const answer = await fresh.context.request.get(base + link); expect(answer.ok(), `${link}: ${answer.status()}`) }
    await list.getByRole('link').first().click(); await fresh.page.waitForURL((url) => url.pathname !== '/backend')
  })
  await freshPhone.step('the steps fit on a phone', async () => { await freshPhone.go('/backend'); await freshPhone.page.getByRole('region', { name: 'Set up your company' }).waitFor(); await freshPhone.settled(); await fits(freshPhone.page) })
  await fresh.step('the list can be hidden', async () => {
    await fresh.go('/backend'); await fresh.page.getByRole('button', { name: 'Hide this list' }).click(); await fresh.page.getByRole('region', { name: 'Set up your company' }).waitFor({ state: 'detached' })
    await fresh.page.reload(); await fresh.settled(); expect(await fresh.page.getByRole('region', { name: 'Set up your company' }).count() === 0, 'it came back')
  })
}
let failed = 0; for (const one of [desk, guest, guestPhone, phone, fresh, freshPhone]) failed += (await one?.close()) ?? 0
await db.end(); console.log(failed ? `${failed} problems` : 'All good')
process.exit(failed ? 1 : 0)
