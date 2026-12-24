// Clicks through accounting the way a small shop would: turn it on, add opening balances, match a bank file, lock a month.
// Usage: NEW_EMAIL=… NEW_PASSWORD=… node tests/clone/walk-accounting.mjs   (an admin of a company with nothing in it)
import { readFile } from 'node:fs/promises'
import { open } from './browser.mjs'
import { call, idOf, signIn } from './lib.mjs'
import { expect, ok, shop, tag } from './shop.mjs'

const login = { email: process.env.NEW_EMAIL, password: process.env.NEW_PASSWORD }
const me = await signIn(login.email, login.password)
const s = shop(me)
const api = (method, path, body) => call(me, method, `/api/${path}`, body)
const made = async (path, body) => ok(await api('POST', path, body)).body.id
const now = new Date(); const pad = (value) => String(value).padStart(2, '0')
const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
const american = `${pad(now.getMonth() + 1)}/${pad(now.getDate())}/${now.getFullYear()}`

// A shop that sold something before anyone thought of accounting.
ok(await api('PUT', 'flexmatica/setup', { prepare: true }))
const item = await s.product('Beans')
const supplierId = await made('purchasing/suppliers', { name: `Mill ${tag}` }); const landlord = await made('purchasing/suppliers', { name: `Rooms ${tag}` })
const orderId = await made('purchasing/orders', { supplierId, lines: [{ variantId: item.variant, quantity: 10, unitCost: 4 }] })
ok(await api('POST', `purchasing/orders/${orderId}/status`, { step: 'place' }))
const line = ok(await api('GET', `purchasing/orders/${orderId}`)).body.order.lines[0].id
ok(await api('POST', 'purchasing/receipts', { orderId, warehouseId: item.warehouse, locationId: item.shelves[0], lines: [{ orderLineId: line, quantity: 10 }] }))
const bill = await made('purchasing/bills', { supplierId, orderId, billedOn: today, lines: [{ orderLineId: line, name: 'Beans', quantity: 10, unitCost: 4 }] })
ok(await api('POST', `purchasing/bills/${bill}/payments`, { amount: 40, paidOn: today }))
const rent = await made('purchasing/bills', { supplierId: landlord, billedOn: today, lines: [{ name: 'Rent of the shop', quantity: 1, unitCost: 100 }] })
const sale = await s.post('/api/sales/orders', { ...s.scope, currencyCode: 'USD', lines: [{ kind: 'product', productId: item.product, productVariantId: item.variant, name: 'Beans', quantity: 6, currencyCode: 'USD', unitPriceNet: 10, unitPriceGross: 11, taxRate: 10 }] })
await made('invoicing/invoices', { orderId: sale.orderId ?? idOf(sale), today }); ok(await s.pay(sale.orderId ?? idOf(sale), 66))

const desk = await open('accounting', login)
const { page } = desk
const main = page.getByRole('main')
const title = (name) => main.getByRole('heading', { name, level: 1 }).waitFor()
const visit = async (path, name) => { await desk.go(`/backend/accounting${path}`); await title(name) }
const pick = async (label, option, where = main) => { await where.getByRole('combobox', { name: label }).click(); await page.getByRole('option', { name: option }).first().click() }
const has = async (text, where = main) => where.getByText(text).first().waitFor()

await desk.step('accounting starts with three questions', async () => {
  await visit('', 'Accounting'); await has('Set up accounting'); await desk.settled(); await desk.shot('before')
  await main.getByRole('button', { name: 'Activate accounting' }).first().click(); await has('Cash balance')
}, { needed: true })
// On a phone, at the same time.
const onPhone = (async () => {
  const phone = await open('accounting-phone', { ...login, phone: true })
  for (const path of ['', '/profit-and-loss', '/balance-sheet', '/trial-balance', '/tax', '/journal', '/journal/create', '/accounts', '/bank?status=matched', '/months']) {
    await phone.step(`on a phone: ${path || 'overview'}`, async () => {
      await phone.go(`/backend/accounting${path}`); await phone.page.getByRole('main').getByRole('heading', { level: 1 }).first().waitFor(); await phone.settled()
      const wide = await phone.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); expect(wide <= 1, `the page is ${wide}px too wide`)
    })
  }
  return phone.close()
})()

await desk.step('the menu has every part', async () => {
  for (const path of ['', '/profit-and-loss', '/balance-sheet', '/trial-balance', '/tax', '/journal', '/accounts', '/bank', '/months']) await page.getByRole('navigation').locator(`a[href="/backend/accounting${path}"]`).first().waitFor()
})
await desk.step('the overview shows the numbers and what is left to do', async () => {
  await has('$26.00'); await has('Enter your opening balances'); await has('Uncategorized bill lines')
})
await desk.step('opening balances are added, and the rest goes to one account', async () => {
  await main.getByRole('link', { name: 'Enter opening balances' }).click(); await title('Opening balances'); await desk.settled()
  await main.getByLabel('Debit, line 1').fill('1000'); await main.getByRole('button', { name: 'Post entry' }).first().click()
  await page.waitForURL(/journal\/[0-9a-f-]{36}/); await has('$1,000.00')
})
await desk.step('the rent is sorted on the bill itself', async () => {
  await desk.go(`/backend/supplier-bills/${rent}`); await has('Expense accounts'); await pick('Account for Rent of the shop', /Rent and utilities/); await page.getByText('Account saved.').first().waitFor()
})
await desk.step('an entry that does not add up is refused, and a right one is saved', async () => {
  await visit('/journal/create', 'New journal entry'); await desk.settled()
  await main.getByLabel('Description').fill('Money from the owner')
  await pick('Account, line 1', /1000 /); await main.getByLabel('Debit, line 1').fill('500'); await pick('Account, line 2', /3000 /); await main.getByLabel('Credit, line 2').fill('400')
  await main.getByRole('button', { name: 'Post entry' }).first().click(); await has(/out of balance by \$100/); await desk.shot('unbalanced')
  await main.getByLabel('Credit, line 2').fill('500'); await main.getByRole('button', { name: 'Post entry' }).first().click(); await page.waitForURL(/journal\/[0-9a-f-]{36}/); await has('Money from the owner')
})
await desk.step('it can be reversed', async () => {
  const button = page.getByRole('button', { name: 'Reverse entry' }); if (await button.count()) await button.first().click(); else await desk.action('Reverse entry')
  await desk.dialog().waitFor(); await desk.shot('reverse'); await desk.dialog().getByRole('button', { name: 'Reverse entry' }).click(); await has('Reversed')
})
await desk.step('a bank file is read, shown and added', async () => {
  await visit('/bank', 'Bank reconciliation'); await main.getByRole('button', { name: 'Import statement' }).click()
  const text = `Date,Description,Amount,Balance\n${american},SHOP CARD PAYMENT,66.00,1026.00\n${american},MILL,-40.00,960.00\n${american},"FEE, MONTHLY",-2.50,1023.50\n`
  await desk.dialog().locator('input[type=file]').setInputFiles({ name: 'bank.csv', mimeType: 'text/csv', buffer: Buffer.from(text) })
  await has('Transactions found: 3', desk.dialog()); await desk.shot('file'); await desk.dialog().getByRole('button', { name: 'Import transactions' }).click(); await has('FEE, MONTHLY')
  expect(await main.getByText('SHOP CARD PAYMENT').count() === 0, 'the payment did not match by itself')
})
await desk.step('the fee is added to the books, and the balance is right', async () => {
  await main.getByRole('button', { name: 'Post entry' }).click(); await pick('Offset account', /Bank and merchant fees/, desk.dialog()); await desk.shot('record')
  await desk.dialog().getByRole('button', { name: 'Post entry' }).click(); await has('Fully reconciled'); await has('$1,023.50')
  await main.getByRole('radio', { name: 'Reconciled', exact: true }).click(); await has('SHOP CARD PAYMENT'); await has('Posted from bank statement')
})
await desk.step('an account can be added and renamed', async () => {
  await visit('/accounts', 'Chart of accounts'); await main.getByRole('button', { name: 'Add account' }).click(); await desk.dialog().getByLabel('Name').fill('Coffee')
  await pick('Account type', 'Operating expenses', desk.dialog()); await desk.shot('dialog'); await desk.dialog().getByRole('button', { name: 'Save' }).click(); await main.getByRole('link', { name: '6100 Coffee' }).waitFor()
})
await desk.step('an account shows what moved it', async () => {
  await main.getByRole('link', { name: /^1000 / }).click(); await page.waitForURL(/accounts\/[0-9a-f-]{36}/); await has('Closing balance'); await has('$1,023.50')
})
for (const [path, name, text] of [['/profit-and-loss', 'Profit and loss', 'Gross profit'], ['/balance-sheet', 'Balance sheet', 'Net income for the year'], ['/trial-balance', 'Trial balance', '3900 Opening balance equity'], [`/tax?from=${today.slice(0, 5)}01-01&to=${today}`, 'Tax report', '10% tax'], ['/journal', 'Journal entries', 'Money from the owner']]) {
  await desk.step(`${name} opens`, async () => { await visit(path, name); await has(text) })
}
await desk.step('the profit and loss can be downloaded', async () => {
  await visit('/profit-and-loss', 'Profit and loss'); await has('Gross profit')
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Download CSV' }).click()])
  const file = await readFile(await download.path(), 'utf8'); expect(file.includes('Rent and utilities'), file.slice(0, 300))
})
await desk.step('a month that is over can be locked and unlocked', async () => {
  if (now.getMonth() === 0) return
  await visit('/months', 'Accounting periods'); const row = main.getByRole('row').nth(2)
  await row.getByRole('button', { name: /^Close / }).click(); await desk.dialog().getByRole('button', { name: 'Close period' }).click(); await has('Closed', row); await desk.shot('locked')
  await row.getByRole('button', { name: /^Reopen / }).click(); await desk.dialog().getByRole('button', { name: 'Reopen period' }).click(); await has('Open', row)
})
await desk.step('the settings can be changed', async () => {
  await desk.go('/backend/config/accounting'); await title('Accounting settings'); await desk.settled(); await pick('Uncategorized expenses', /Office supplies and software/)
  await main.getByRole('button', { name: 'Save' }).first().click(); await page.getByText('Settings saved.').first().waitFor()
})
await desk.step('the overview has nothing left to do', async () => { await visit('', 'Accounting'); await has('Cash balance'); await has(', reconciled'); expect(await main.getByText('To do').count() === 0, 'something is still to do') })

process.exit((await desk.close()) + (await onPhone) ? 1 : 0)
