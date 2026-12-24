// Clicks through buying the way a person would: supplier, purchase order, receiving, bill, payment and costs.
// Usage: node tests/clone/walk-buy.mjs   (needs the app running)
import { open } from './browser.mjs'
import { signIn } from './lib.mjs'
import { expect, same, shop, tag } from './shop.mjs'

const s = shop(await signIn('admin@acme.com'))
const item = await s.product('Walkbuy')
const name = `Harbor Goods ${tag}`
const b = await open('buy')
const { page } = b
const button = (label, options = {}) => page.getByRole('button', { name: label, exact: true, ...options })
const field = (label) => page.getByRole('textbox', { name: new RegExp(`^${label}, `) })
const saveForm = () => page.getByRole('button', { name: /^Save( draft)?$/ }).first().click()

await b.step('the menu has a Purchasing group', async () => {
  await b.go('/backend/purchase-orders')
  for (const label of ['Purchase orders', 'Suppliers', 'Receiving', 'Supplier bills', 'Product costing']) await page.getByRole('navigation').getByRole('link', { name: label, exact: true }).first().waitFor()
})
await b.step('add a supplier', async () => {
  await b.go('/backend/suppliers'); await page.getByRole('link', { name: 'Add supplier' }).first().click(); await page.waitForURL(/suppliers\/create/)
  await page.getByRole('textbox').nth(0).waitFor()
  await page.locator('[data-crud-field-id="name"] input').fill(name)
  await page.locator('[data-crud-field-id="email"] input').fill('orders@example.com')
  await page.locator('[data-crud-field-id="paymentDetails"] textarea').fill('Bank of Boston 123')
  await b.shot('supplier form'); await saveForm(); await page.waitForURL(/suppliers$/)
  await page.getByPlaceholder('Search by name').fill(name)
  await page.getByText(name).first().waitFor()
})
await b.step('write a purchase order', async () => {
  await b.go('/backend/purchase-orders/create')
  const supplier = page.locator('[data-crud-field-id="supplierId"]')
  await supplier.getByRole('combobox').fill(name); await supplier.getByRole('option', { name }).click()
  await page.getByPlaceholder(/Add a product/).fill(`Walkbuy-${tag}`)
  const found = page.getByRole('option', { name: `Test Walkbuy-${tag}` }); await found.waitFor(); await b.shot('product search'); await found.click()
  await field('Quantity').fill('10'); await field('Unit cost').fill('4.5')
  await b.shot('order form'); await saveForm(); await page.waitForURL(/purchase-orders\/[\w-]{30,}$/)
  await page.getByText('$45.00').first().waitFor(); await page.getByText('Draft', { exact: true }).first().waitFor()
}, { needed: true })
const order = page.url()
await b.step('place it', async () => {
  await button('Place order').click(); await page.getByText('Ordered', { exact: true }).first().waitFor()
})
await b.step('it waits under Receiving', async () => { await b.go('/backend/receiving'); await page.getByText(name).first().waitFor() })
await b.step('receive part of it', async () => {
  await page.goto(order); await button('Receive goods').click()
  const dialog = b.dialog()
  const warehouse = dialog.getByRole('combobox').first(); await warehouse.click(); await page.getByRole('option', { name: `Walkbuy-${tag}` }).click()
  const quantity = dialog.getByRole('textbox').first()
  await quantity.fill('11'); await dialog.getByText('Enter a number from 0 to 10.').waitFor(); await quantity.fill('6'); await b.shot('receive dialog')
  await dialog.getByRole('button', { name: 'Receive goods' }).click(); await dialog.waitFor({ state: 'hidden' })
  await page.getByText('Partially received').first().waitFor(); same((await s.stock(item)).onHand, 6, 'stock')
}, { needed: true })
await b.step('add its bill', async () => {
  await page.getByRole('link', { name: 'Add bill' }).click(); await page.waitForURL(/supplier-bills\/create/)
  await field('Quantity').waitFor(); expect(await field('Quantity').inputValue() === '6', `it bills ${await field('Quantity').inputValue()}`)
  await page.locator('[data-crud-field-id="supplierReference"] input').fill(`HG-${tag}`)
  await b.shot('bill form'); await saveForm(); await page.waitForURL(/supplier-bills\/[\w-]{30,}$/)
  await page.getByText('Unpaid', { exact: true }).first().waitFor(); await page.getByText('$27.00').first().waitFor()
}, { needed: true })
const bill = page.url()
await b.step('pay part of the bill, then the rest', async () => {
  for (const [amount, status] of [['10', 'Partially paid'], ['17', 'Paid']]) {
    await button('Record payment').click(); const dialog = b.dialog(); await dialog.getByText('Bank of Boston 123').waitFor()
    await dialog.getByRole('textbox').first().fill('99'); await dialog.getByText(/Enter an amount up to/).waitFor(); await dialog.getByRole('textbox').first().fill(amount)
    if (amount === '10') await b.shot('pay dialog')
    await dialog.getByRole('button', { name: 'Record payment' }).click(); await dialog.waitFor({ state: 'hidden' }); await page.getByText(status, { exact: true }).first().waitFor()
  }
  expect(await button('Record payment').count() === 0, 'it can still be paid')
})
await b.step('remove a payment', async () => {
  await button('Delete payment').first().click(); await b.dialog().getByRole('button', { name: 'Delete payment' }).click(); await page.getByText('Partially paid', { exact: true }).first().waitFor()
})
await b.step('edit the bill', async () => {
  await b.action('Edit'); await page.waitForURL(/\/edit$/); await page.locator('[data-crud-field-id="note"] textarea').fill('Checked by hand'); await saveForm()
  await page.waitForURL(bill); await page.getByText('Checked by hand').waitFor()
})
await b.step('print the order', async () => {
  await page.goto(order); await page.getByRole('button', { name: 'Actions', exact: true }).waitFor()
  const print = page.getByRole('link', { name: 'Print or save as PDF' })
  const [popup] = await Promise.all([b.context.waitForEvent('page'), await print.count() ? print.click() : b.action('Print or save as PDF')])
  await popup.getByRole('article').getByText(name).first().waitFor(); await popup.waitForFunction(() => window.printed === true)
  if (process.env.SHOTS) await popup.screenshot({ path: `${process.env.SHOTS}/buy-sheet.png`, fullPage: true })
  await popup.close()
})
await b.step('close the order, then open it again', async () => {
  await b.action('Close order'); await b.dialog().getByRole('button', { name: 'Close order' }).click(); await page.getByText('Closed', { exact: true }).first().waitFor()
  await b.action('Reopen order'); await page.getByText('Partially received').first().waitFor()
})
await b.step('the product cost is known, and can be changed', async () => {
  await b.go('/backend/product-costs'); await page.getByPlaceholder('Search by name or SKU').fill(`Walkbuy-${tag}`)
  await page.getByRole('cell', { name: '$4.50', exact: true }).waitFor(); await page.getByText('$27.00').waitFor(); await page.getByText(`Test Walkbuy-${tag}`).first().click()
  const dialog = b.dialog(); await dialog.getByText(/6 received at \$4.50/).waitFor(); await dialog.getByRole('textbox').fill('5'); await b.shot('cost dialog')
  await dialog.getByRole('button', { name: 'Save' }).click(); await dialog.waitFor({ state: 'hidden' }); await page.getByText('$30.00').waitFor()
})
await b.step('the list of bills shows it', async () => { await b.go('/backend/supplier-bills'); await page.getByText(name).first().waitFor() })
await b.step('a page that is not there explains itself', async () => { await b.go('/backend/supplier-bills/00000000-0000-4000-8000-000000000000'); await page.getByText('We could not find this bill.').waitFor(); b.forgetProblems() })
const problems = await b.close()

const phone = await open('buy-phone', { phone: true })
for (const path of [order, bill, `${order}/edit`, ...['suppliers', 'suppliers/create', 'purchase-orders', 'receiving', 'supplier-bills', 'product-costs'].map((part) => new URL(`/backend/${part}`, order).href)]) {
  await phone.step(`phone: ${new URL(path).pathname.replace(/[\w-]{30,}/, '(one)')}`, async () => {
    await phone.page.goto(path); await phone.page.waitForLoadState('networkidle')
    const wide = await phone.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(wide <= 1, `the page is ${wide}px wider than the phone`)
  })
}
process.exit(problems + await phone.close() ? 1 : 0)
