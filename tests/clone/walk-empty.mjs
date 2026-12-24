// Opens every list of a company with nothing in it, and checks that each one shows a moving picture with its message.
// Usage: NEW_EMAIL=… NEW_PASSWORD=… node tests/clone/walk-empty.mjs   (an admin of a company with nothing in it)
import { open } from './browser.mjs'
import { expect } from './shop.mjs'

const who = { email: process.env.NEW_EMAIL, password: process.env.NEW_PASSWORD }
const PAGES = [
  '/backend/sales/orders', '/backend/sales/quotes', '/backend/customers/companies', '/backend/customers/people', '/backend/customers/deals',
  '/backend/catalog/products', '/backend/catalog/categories', '/backend/catalog/prices', '/backend/invoices', '/backend/payments',
  '/backend/purchase-orders', '/backend/receiving', '/backend/suppliers', '/backend/supplier-bills', '/backend/product-costs', '/backend/approvals',
  '/backend/reports/sales', '/backend/reports/profit', '/backend/reports/stock-value', '/backend/reports/low-stock', '/backend/reports/accounts-receivable', '/backend/reports/accounts-payable',
  '/backend/wms/inventory', '/backend/wms/movements', '/backend/wms/reservations', '/backend/wms/lots', '/backend/wms/asns', '/backend/wms/receiving', '/backend/wms/putaway', '/backend/wms/warehouses', '/backend/wms/locations', '/backend/wms/zones', '/backend/exchange-rates',
]
const only = process.env.ONLY?.split(',')
const [desk, phone] = await Promise.all([open('empty', who), open('empty-phone', { ...who, phone: true })])
const looks = async (w, path) => {
  await w.go(path); await w.page.locator('main [data-hairline] svg path').first().waitFor({ state: 'attached' })
  const { wide, room } = await w.page.evaluate(() => ({ wide: document.documentElement.scrollWidth, room: window.innerWidth })); expect(wide <= room + 1, `the page is ${wide} wide on a ${room} screen`)
}
// The guide gives a new company its currencies and statuses, which the reports need.
await desk.go('/backend/setup'); await desk.page.getByRole('heading', { level: 1, name: /^Set up / }).waitFor()
const list = only ?? PAGES
await Promise.all([desk, phone].map(async (w, i) => { for (const path of list) await w.step(`${path}${i ? ' on a phone' : ''}`, () => looks(w, path)) }))
process.exit((await desk.close()) + (await phone.close()) ? 1 : 0)
