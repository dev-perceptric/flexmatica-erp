// Takes a brand new company through the whole setup guide in a browser, up to a paid invoice.
// Usage: NEW_EMAIL=… NEW_PASSWORD=… node tests/clone/walk-setup.mjs   (an admin of a company with nothing in it; PHONE=1 for a phone)
import { open } from './browser.mjs'
import { call, signIn } from './lib.mjs'
import { expect, ok, tag } from './shop.mjs'

const who = { email: process.env.NEW_EMAIL, password: process.env.NEW_PASSWORD }
const phone = Boolean(process.env.PHONE)
const guide = async () => ok(await call(await signIn(who.email, who.password), 'GET', '/api/flexmatica/setup/guide')).body
const w = await open(phone ? 'setup-phone' : 'setup', { ...who, phone })
const { page } = w
const fits = async () => { const { wide, room } = await page.evaluate(() => ({ wide: document.documentElement.scrollWidth, room: window.innerWidth })); expect(wide <= room + 1, `the page is ${wide} wide on a ${room} screen`) }
const heading = (name) => page.getByRole('heading', { name, exact: true }).waitFor()
const next = (name = 'Save and continue') => page.getByRole('button', { name, exact: true }).click()
const drawn = async () => { await page.locator('[data-hairline] svg').first().waitFor(); expect(await page.locator('[data-hairline] svg path, [data-hairline] svg polygon').count() > 5, 'the picture is empty') }
const needed = { needed: true }

await w.step('Home shows the guide, and its button starts it', async () => {
  await w.go('/backend'); const card = page.getByRole('region', { name: 'Set up your company' }); await card.waitFor(); await w.settled(); await w.shot('home')
  await card.getByRole('link', { name: 'Start setup' }).click(); await page.waitForURL(/backend\/setup$/)
  await page.getByRole('heading', { level: 1, name: /Let’s set up/ }).waitFor(); await drawn(); expect(await page.locator('[data-hairline]').count() === 7, 'not every step has a picture'); await fits(); await page.waitForTimeout(700)
}, needed)
await w.step('1. the company', async () => {
  await page.getByRole('button', { name: 'Start', exact: true }).click(); await heading('Tell us about your company'); await drawn(); await fits()
  await page.getByLabel('Business name').fill('Birch & Co'); await page.getByLabel('Business address').fill('12 Mill Lane\nPortland'); expect(/USD/.test(await page.getByLabel(/Main currency/).evaluate((field) => field.value || field.textContent)), 'no currency is chosen'); await w.shot('company'); await next(); await heading('Where do you keep your stock?')
}, needed)
await w.step('2. the place', async () => { await fits(); await w.shot('place'); await next(); await heading('Add something you sell') }, needed)
await w.step('3. a product, and a clear message when something is missing', async () => {
  await fits(); await next(); expect(await page.getByRole('heading', { name: 'Add something you sell' }).count() === 1, 'an empty product was saved'); await w.shot('product-empty')
  await page.getByLabel('Name', { exact: false }).first().fill('Oak desk'); await page.getByLabel(/Price for one/).fill('249.50'); await page.getByLabel(/How many do you have/).fill('12'); await w.shot('product'); await next(); await heading('Add a customer')
}, needed)
await w.step('4. a customer', async () => {
  await fits(); await page.getByLabel(/Company name/).fill('Harbor Cafe'); await page.getByLabel(/Email/).fill(`harbor-${tag}@example.com`); await w.shot('customer'); await next(); await heading('Add someone from your team')
}, needed)
await w.step('5. a colleague', async () => {
  await fits(); await page.getByLabel(/^Name/).fill('Robin Vale'); await page.getByLabel(/^Email/).fill(`robin-${tag}@example.com`)
  const password = page.getByLabel(/First password/); if (await password.count()) await password.last().fill(`Oak-${tag}-7!`); await w.shot('team'); await next(); await heading('Go through one sale')
}, needed)
await w.step('6. the order', async () => {
  await fits(); const price = page.getByLabel(/Price for one/); await price.waitFor(); expect(await price.inputValue() === '249.5', `the price is ${await price.inputValue()}`)
  await page.getByLabel('How many').fill('3'); await w.shot('order'); await next('Make the order'); await page.getByRole('button', { name: 'Mark as shipped' }).waitFor()
  const { sale } = await guide(); const { items: [order] } = ok(await call(await signIn(who.email, who.password), 'GET', `/api/sales/orders?id=${sale.orderId}`)).body; expect(order.status === 'confirmed', `the order is ${order.status}`)
}, needed)
await w.step('the page can be loaded again in the middle of the sale', async () => { await page.reload(); await page.getByRole('button', { name: 'Mark as shipped' }).waitFor() })
await w.step('shipping lowers the stock', async () => { await next('Mark as shipped'); await page.getByText('You now have 9 left in stock.').waitFor() }, needed)
await w.step('the invoice', async () => {
  await next('Make the invoice'); const link = page.getByRole('link', { name: /Open invoice/ }); await link.waitFor(); const response = await w.context.request.get(new URL(await link.getAttribute('href'), page.url()).href); expect(response.ok(), 'the invoice does not open')
}, needed)
await w.step('the payment', async () => {
  const { sale } = await guide(); expect(Number(await page.getByLabel(/How much came in/).inputValue()) === Number(sale.due), 'the amount is not what is left to pay')
  await next('Save the payment'); await page.getByText('Paid in full.').waitFor(); await fits()
}, needed)
await w.step('the end, with good next steps', async () => {
  await next('Continue'); await heading('You’re open for business'); await drawn(); await fits()
  for (const link of await page.getByRole('main').getByRole('link').all()) { const href = await link.getAttribute('href'); const response = await w.context.request.get(new URL(href, page.url()).href); expect(response.ok(), `${href} answers ${response.status()}`) }
  const { steps } = await guide(); expect(steps.every(({ done }) => done), JSON.stringify(steps))
})
await w.step('Home no longer shows the guide', async () => { await page.getByRole('link', { name: 'Go to Home' }).click(); await page.getByRole('heading', { name: 'Home', level: 1 }).waitFor(); await w.settled(); expect(await page.getByRole('region', { name: 'Set up your company' }).count() === 0, 'it is still there') })
await w.step('going back to a finished step shows what was saved', async () => {
  await w.go('/backend/setup'); await page.getByRole('link', { name: /Your company/ }).click(); await heading('Tell us about your company'); expect(await page.getByLabel('Business name').inputValue() === 'Birch & Co', 'the name is gone')
  await page.goBack(); await page.getByRole('heading', { level: 1, name: /Let’s set up/ }).waitFor()
})
process.exit(await w.close() ? 1 : 0)
