// Clicks through a return and a credit note the way a person would.
// Usage: node tests/clone/walk-sell.mjs   (needs the app running)
import { open } from './browser.mjs'
import { signIn } from './lib.mjs'
import { expect, ok, shop } from './shop.mjs'

const s = shop(await signIn('admin@acme.com'))
const item = await s.product('w-sell', { onHand: 40 })
const order = await s.order(item, 12, { price: 20 })
await s.settles(item, 40, 12, 'after confirming')
ok(await s.ship(order, 12))
const b = await open('sell')
const { page } = b

await b.step('make an invoice from the order', async () => {
  await b.go(`/backend/sales/orders/${order.id}`); await b.tab('Invoices')
  await page.getByRole('button', { name: 'Create invoice' }).click(); await page.waitForURL(/backend\/invoices\/[\w-]+$/)
  await page.getByRole('heading', { name: /INV-/ }).waitFor()
})
const invoice = page.url()
await b.step('the order asks to check returned goods', async () => {
  ok(await s.sendBack(order, 3)); await b.go(`/backend/sales/orders/${order.id}`)
  await page.getByRole('button', { name: 'Inspect return' }).click()
  const dialog = b.dialog(); await dialog.getByText('3 returned').waitFor(); await b.shot('check dialog')
  await dialog.getByRole('textbox').fill('9'); await dialog.getByText('Enter a number from 0 to 3.').waitFor()
  await dialog.getByRole('textbox').fill('2'); await dialog.getByRole('button', { name: 'Save' }).click()
  await dialog.waitFor({ state: 'hidden' }); await page.getByRole('button', { name: 'Inspect return' }).waitFor({ state: 'hidden' })
  await page.getByText('2 restocked, 1 written off').waitFor()
})
await b.step('the invoice offers a credit note', async () => {
  await page.goto(invoice); await page.getByRole('button', { name: 'Credit $60.00' }).click()
  await b.dialog().getByLabel('Note to the customer').fill('Three items came back.'); await b.shot('credit dialog')
  await b.dialog().getByRole('button', { name: 'Issue credit note' }).click(); await b.dialog().waitFor({ state: 'hidden' })
  await page.getByText('$180.00').first().waitFor()
  expect(await page.getByRole('button', { name: /^Credit \$/ }).count() === 0, 'it still offers a credit note')
})
await b.step('open and print the credit note', async () => {
  await page.getByRole('link', { name: /^C\w+-/ }).click(); await page.waitForURL(/credit-notes\//); await page.getByText('Total credited').waitFor()
  const [popup] = await Promise.all([b.context.waitForEvent('page'), page.getByRole('link', { name: 'Print or save as PDF' }).click()])
  await popup.getByText('Three items came back.').waitFor(); await popup.waitForFunction(() => window.printed === true); await popup.close()
})
await b.step('the list shows it', async () => { await b.go('/backend/credit-notes'); await page.getByText(/^C\w+-/).first().waitFor() })
await b.step('record a payment that is too high, then a refund', async () => {
  ok(await s.pay(order.id, 200)); await page.goto(invoice); await page.getByText(/has overpaid this order by \$20.00/).waitFor(); await b.shot('refund notice')
  await page.getByRole('button', { name: 'Record refund' }).click(); await b.dialog().getByRole('button', { name: 'Record refund' }).click()
  await page.getByText(/has overpaid this order by \$20.00/).waitFor({ state: 'hidden' })
})
await b.step('send the invoice', async () => {
  await page.getByRole('button', { name: 'Send', exact: true }).click(); const dialog = b.dialog()
  expect(await dialog.getByRole('button', { name: 'Send', exact: true }).isDisabled(), 'it can be sent without an address')
  await dialog.getByLabel('Email address').fill('buyer@example.com'); await b.shot('send dialog')
  await dialog.getByRole('button', { name: 'Send', exact: true }).click(); await dialog.waitFor({ state: 'hidden' }); await page.getByText(/Emailed on/).waitFor()
})
await b.step('the customer opens the link without signing in', async () => {
  const id = invoice.split('/').pop()
  const { sharePath } = await s.get(`/api/invoicing/invoices/${id}`)
  await b.context.clearCookies({ name: /auth/ }); await b.go(sharePath); await page.getByRole('article').waitFor()
  expect(await page.getByText('Credit notes').count() === 1 && await page.getByRole('navigation').count() === 0, 'the page shows more than the invoice')
})
await b.step('a wrong link explains itself', async () => { await b.go('/invoice/00000000-0000-4000-8000-000000000000/abc'); await page.getByText('This link does not work', { exact: true }).waitFor(); b.forgetProblems() })
process.exit(await b.close() ? 1 : 0)
