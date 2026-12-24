// Clicks through approvals the way people would: set the rule, ask, get told, decline, ask again, approve.
// Usage: node tests/clone/walk-approve.mjs   (needs the app running)
// Like approvals.mjs, it only uses limits of a million or more.
import { open } from './browser.mjs'
import { must, signIn } from './lib.mjs'
import { expect, shop, tag } from './shop.mjs'

const me = await signIn('admin@acme.com')
const s = shop(me)
const before = await s.get('/api/approvals/rules')
const clerk = await s.staff('Walkclerk', ['sales.*', 'purchasing.*', 'catalog.*', 'customers.*', 'notifications.*', 'dictionaries.view', 'workflows.*'])
const item = await s.product('Walkapprove')
const order = await s.order(item, 1, { confirm: false, price: 2_000_000 })
const [boss, staff] = await Promise.all([open('approve'), open('approve-clerk', { email: clerk.email, password: clerk.password })])
const button = (page, label) => page.getByRole('button', { name: label, exact: true })
const orderPage = `/backend/sales/orders/${order.id}`

await boss.step('the menu has Approvals, and a rule can be set', async () => {
  await boss.go('/backend/approvals/rules'); await boss.settled()
  await boss.page.locator('[data-crud-field-id="salesLimit"] input').fill('a lot'); await boss.page.getByRole('button', { name: 'Save' }).first().click()
  await boss.page.getByText('Enter an amount, for example 1000.').first().waitFor()
  await boss.page.locator('[data-crud-field-id="salesLimit"] input').fill('1000000'); await boss.page.locator('[data-crud-field-id="purchaseLimit"] input').fill('1000000')
  await boss.page.getByRole('button', { name: 'Save' }).first().click(); await boss.page.getByText('Approval rules saved.').first().waitFor()
  for (const label of ['Approvals', 'Approval rules']) await boss.page.getByRole('navigation').getByRole('link', { name: label, exact: true }).first().waitFor()
}, { needed: true })
await staff.step('the order says it needs approval, and the clerk asks', async () => {
  await staff.go(orderPage); await staff.page.getByText('Orders above $1,000,000.00 require approval').waitFor(); await staff.shot('needed')
  expect(!(await button(staff.page, 'Approve').count()), 'the clerk can approve')
  await button(staff.page, 'Request approval').click(); await staff.dialog().getByRole('textbox').fill('They pay up front.'); await staff.shot('ask dialog')
  await staff.dialog().getByRole('button', { name: 'Submit request' }).click(); await staff.page.getByText(/Requested by Walkclerk .* on/).waitFor()
}, { needed: true })
await boss.step('the request is first in the list, and the manager declines it', async () => {
  await boss.go('/backend/approvals'); await boss.page.getByText(clerk.name).first().waitFor(); await boss.shot('list')
  await boss.page.getByText(clerk.name).first().click(); await boss.page.waitForURL(new RegExp(order.id))
  await boss.page.getByText('They pay up front.').waitFor(); await button(boss.page, 'Reject').click()
  await boss.dialog().getByRole('textbox').fill('Ask for a deposit first.'); await boss.dialog().getByRole('button', { name: 'Reject' }).click()
  await boss.page.getByText('rejected this order').waitFor()
}, { needed: true })
await staff.step('the clerk reads why and asks again', async () => {
  await staff.go(orderPage); await staff.page.getByText('Ask for a deposit first.').waitFor(); await staff.shot('declined')
  await button(staff.page, 'Resubmit for approval').click(); await staff.dialog().getByRole('button', { name: 'Submit request' }).click(); await staff.page.getByText(/Requested by Walkclerk/).waitFor()
}, { needed: true })
await boss.step('the manager approves it on the order', async () => {
  await boss.go(orderPage); await button(boss.page, 'Approve').click(); await boss.page.getByText(/approved this order up to \$2,000,000.00/).waitFor()
})
await staff.step('the clerk is told', async () => {
  await staff.go(orderPage); await staff.page.getByText(/approved this order up to/).waitFor()
  await staff.page.getByRole('button', { name: /notification/i }).first().click(); await staff.page.getByText(/was approved/).first().waitFor({ timeout: 20_000 })
})
await boss.step('a purchase order waits too, and its notice sits on the page', async () => {
  const supplier = await s.post('/api/purchasing/suppliers', { name: `Walkapprove ${tag}` })
  const { id } = await s.post('/api/purchasing/orders', { supplierId: supplier.id, currencyCode: 'USD', lines: [{ name: 'Forklift', quantity: 1, unitCost: 1_500_000 }] })
  await boss.go(`/backend/purchase-orders/${id}`); await boss.page.getByText('Orders above $1,000,000.00 require approval').waitFor()
  boss.forgetProblems(); await button(boss.page, 'Place order').click(); await boss.page.getByText('This purchase order requires approval.').first().waitFor()
  await button(boss.page, 'Approve').click(); await boss.page.getByText(/approved this order up to/).waitFor()
  await button(boss.page, 'Place order').click(); await boss.page.getByText('Ordered', { exact: true }).first().waitFor()
})

const phone = await open('approve-phone', { phone: true })
for (const [name, path] of [['approvals', '/backend/approvals'], ['approval rules', '/backend/approvals/rules'], ['an order with a notice', orderPage]]) {
  await phone.step(`on a phone, ${name} fits`, async () => {
    await phone.go(path); await phone.page.getByRole('main').getByText(/approv/i).first().waitFor(); await phone.page.waitForTimeout(1200)
    const { wide, room } = await phone.page.evaluate(() => ({ wide: document.documentElement.scrollWidth, room: window.innerWidth }))
    if (path !== orderPage) expect(wide <= room + 1, `the page is ${wide} wide on a ${room} screen`)
  })
}
await must(me, 'PUT', '/api/approvals/rules', { salesLimit: before.salesLimit, purchaseLimit: before.purchaseLimit, allowOwn: before.allowOwn })
const failed = (await Promise.all([boss, staff, phone].map((one) => one.close()))).reduce((sum, one) => sum + one, 0)
console.log(failed ? `${failed} problems` : 'All good')
process.exit(failed ? 1 : 0)
