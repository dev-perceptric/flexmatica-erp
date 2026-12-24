// Clicks through the reports and the list on the home page the way people would.
// Usage: node tests/clone/walk-reports.mjs   (needs the app running)
import { readFile } from 'node:fs/promises'
import { open } from './browser.mjs'
import { signIn } from './lib.mjs'
import { expect, shop, tag } from './shop.mjs'

const s = shop(await signIn('admin@acme.com'))
const item = await s.product('Walkreport', { onHand: 12 })
await s.post(`/api/purchasing/costs/${item.variant}`, { unitCost: 2 })
await s.order(item, 4, { price: 9_000 })
const PAGES = [
  ['Sales', 'sales'], ['Gross profit', 'profit'], ['Inventory valuation', 'stock-value'],
  ['Low stock', 'low-stock'], ['Accounts receivable', 'accounts-receivable'], ['Accounts payable', 'accounts-payable'],
]
const [desk, phone] = await Promise.all([open('reports'), open('reports-phone', { phone: true })])
const { page } = desk
const table = page.getByRole('main').getByRole('table')
const loaded = (where) => where.getByRole('main').locator('dl').first().waitFor()

await desk.step('the menu has every report', async () => {
  await desk.go('/backend/reports/sales'); await loaded(page)
  for (const [label, path] of PAGES) await page.getByRole('navigation').locator(`a[href="/backend/reports/${path}"]`).filter({ hasText: label }).first().waitFor()
  await page.locator('.recharts-bar-rectangle').first().waitFor()
})
await desk.step('sales by product shows the new sale first, and opens the product', async () => {
  await page.getByRole('radio', { name: 'Product' }).click(); await page.waitForURL(/by=product/)
  const row = table.getByRole('row').filter({ hasText: `Walkreport-${tag}` }).first(); await row.waitFor(); expect((await row.innerText()).includes('$36,000.00'), await row.innerText())
  await desk.shot('by product'); await row.click(); await page.waitForURL(/catalog\/products/)
  await page.goBack(); await page.waitForURL(/by=product/); expect(await page.getByRole('radio', { name: 'Product' }).isChecked(), 'the choice was lost')
})
await desk.step('another period can be picked', async () => {
  await page.getByRole('button', { name: 'Period' }).click(); await desk.shot('period'); await page.getByRole('button', { name: /last 7 days/i }).click()
  const apply = page.getByRole('button', { name: 'Apply' }); if (await apply.count()) await apply.click()
  await page.waitForURL((url) => Date.parse(url.searchParams.get('to')) - Date.parse(url.searchParams.get('from')) < 8 * 86_400_000)
  await page.getByRole('radio', { name: 'Date' }).click(); await table.getByRole('columnheader', { name: 'Day' }).waitFor()
})
await desk.step('the CSV file has the same numbers', async () => {
  await desk.go('/backend/reports/profit?by=product'); await loaded(page)
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Download CSV' }).click()])
  const file = await readFile(await download.path(), 'utf8'); expect(/^profit-\d{4}-\d\d-\d\d\.csv$/.test(download.suggestedFilename()), download.suggestedFilename())
  expect(file.includes(`Walkreport-${tag}`) && file.split('\r\n').find((line) => line.includes(`Walkreport-${tag}`)).includes('36000'), file.slice(0, 200))
})
for (const [label, path] of PAGES.slice(1)) {
  await desk.step(`${label} opens`, async () => { await desk.go(`/backend/reports/${path}`); await page.getByRole('heading', { name: label, level: 1 }).waitFor(); await loaded(page); await page.waitForTimeout(900) })
}
await desk.step('the home page starts with what needs attention', async () => {
  await desk.go('/backend'); const link = page.getByRole('main').getByRole('link', { name: /Overdue invoices/ }); await link.waitFor(); await desk.shot('home')
  await link.click(); await page.waitForURL(/accounts-receivable\?by=document/); await table.getByRole('columnheader', { name: 'Days past due' }).waitFor()
})
for (const [label, path] of [...PAGES, ['Home', '']]) {
  await phone.step(`on a phone, ${label} fits`, async () => {
    await phone.go(path ? `/backend/reports/${path}` : '/backend'); await (path ? loaded(phone.page) : phone.page.getByRole('link', { name: /Overdue invoices/ }).waitFor()); await phone.page.waitForTimeout(1200)
    const { wide, room } = await phone.page.evaluate(() => ({ wide: document.documentElement.scrollWidth, room: window.innerWidth }))
    expect(wide <= room + 1, `the page is ${wide} wide on a ${room} screen`)
  })
}
const failed = (await desk.close()) + (await phone.close())
console.log(failed ? `${failed} problems` : 'All good')
process.exit(failed ? 1 : 0)
