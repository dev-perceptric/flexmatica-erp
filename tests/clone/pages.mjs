// Opens every page the app knows about and records what happened.
// Usage: node tests/clone/pages.mjs [--phone] [--only /backend/wms] [--workers 4]
// Needs the app running on BASE_URL and DATABASE_URL set, for finding sample record ids.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import pg from 'pg'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const args = process.argv.slice(2)
const valueOf = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const phone = args.includes('--phone')
const only = valueOf('--only', '')
const workers = Number(valueOf('--workers', '4'))
const base = process.env.BASE_URL || 'http://localhost:3000'
const root = path.resolve(import.meta.dirname, '../..')
const shots = path.join(root, 'docs/screenshots/clone', phone ? 'phone' : 'desktop')
const generated = path.join(root, '.mercato/generated')

const patterns = new Set(['/backend'])
for (const file of fs.readdirSync(generated).filter((name) => name.endsWith('.ts'))) {
  if (file.startsWith('api-')) continue
  const source = fs.readFileSync(path.join(generated, file), 'utf8')
  for (const match of source.matchAll(/pattern: ?["']([^"']+)["']/g)) patterns.add(match[1])
}

// Which table supplies a real id for each page that needs one.
const TABLES = {
  '/backend/catalog/categories/[id]/edit': 'catalog_product_categories',
  '/backend/catalog/prices/[id]/edit': 'catalog_product_variant_prices',
  '/backend/catalog/products/[id]': 'catalog_products',
  '/backend/checkout/pay-links/[id]': 'checkout_links',
  '/backend/checkout/templates/[id]': 'checkout_link_templates',
  '/backend/checkout/templates/[id]/preview': 'checkout_link_templates',
  '/backend/config/scheduled-jobs/[id]': 'scheduled_jobs',
  '/backend/config/scheduled-jobs/[id]/edit': 'scheduled_jobs',
  '/backend/currencies/[id]': 'currencies',
  '/backend/customer_accounts/roles/[id]': 'customer_roles',
  '/backend/customer_accounts/users/[id]': 'customer_users',
  '/backend/customers/companies-v2/[id]': "customer_entities where kind='company'",
  '/backend/customers/companies/[id]': "customer_entities where kind='company'",
  '/backend/customers/people-v2/[id]': "customer_entities where kind='person'",
  '/backend/customers/people/[id]': "customer_entities where kind='person'",
  '/backend/customers/deals/[id]': 'customer_deals',
  '/backend/definitions/[id]': 'workflow_definitions',
  '/backend/directory/organizations/[id]/edit': 'organizations',
  '/backend/directory/tenants/[id]/edit': 'tenants',
  '/backend/feature-toggles/global/[id]': 'feature_toggles',
  '/backend/feature-toggles/global/[id]/edit': 'feature_toggles',
  '/backend/invoices/[id]': 'sales_invoices',
  '/backend/credit-notes/[id]': 'sales_credit_memos',
  '/backend/suppliers/[id]': 'purchasing_suppliers',
  '/backend/purchase-orders/[id]': 'purchasing_orders',
  '/backend/purchase-orders/[id]/edit': 'purchasing_orders',
  '/backend/supplier-bills/[id]': 'purchasing_bills',
  '/backend/supplier-bills/[id]/edit': 'purchasing_bills',
  '/invoices/[id]/print': 'sales_invoices',
  '/credit-notes/[id]/print': 'sales_credit_memos',
  '/purchase-orders/[id]/print': 'purchasing_orders',
  '/backend/planner/availability-rulesets/[id]': 'planner_availability_rule_sets',
  '/backend/resources/resource-types/[id]/edit': 'resources_resource_types',
  '/backend/resources/resources/[id]': 'resources_resources',
  '/backend/roles/[id]/edit': 'roles',
  '/backend/rules/[id]': 'business_rules',
  '/backend/sales/documents/[id]': 'sales_orders',
  '/backend/sales/orders/[id]': 'sales_orders',
  '/backend/sales/quotes/[id]': 'sales_quotes',
  '/backend/staff/team-members/[id]': 'staff_team_members',
  '/backend/staff/team-roles/[id]/edit': 'staff_team_roles',
  '/backend/staff/teams/[id]/edit': 'staff_teams',
  '/backend/staff/time-tracking/projects/[id]': 'staff_time_projects',
  '/backend/staff/time-tracking/projects/[id]/board': 'staff_time_projects',
  '/backend/staff/time-tracking/projects/[id]/edit': 'staff_time_projects',
  '/backend/staff/time-tracking/reports/[id]': 'staff_time_reports',
  '/backend/staff/timesheets/projects/[id]': 'staff_time_projects',
  '/backend/staff/timesheets/projects/[id]/edit': 'staff_time_projects',
  '/backend/users/[id]/edit': 'users',
  '/backend/data-sync/runs/[id]': 'sync_runs',
  '/backend/entities/user/[entityId]/records/[recordId]': 'custom_entities_storage',
  '/backend/events/[id]': 'workflow_events',
  '/backend/instances/[id]': 'workflow_instances',
  '/backend/tasks/[id]': 'user_tasks',
  '/backend/warranty_claims/[id]': 'warranty_claims',
  '/backend/warranty_claims/[id]/edit': 'warranty_claims',
  '/backend/webhooks/[id]': 'webhooks',
  '/backend/messages/[id]': 'messages',
  '/backend/staff/leave-requests/[id]': 'staff_leave_requests',
  '/backend/staff/my-leave-requests/[id]': 'staff_leave_requests',
  '/backend/wms/asns/[id]': 'wms_asns',
  '/backend/wms/location/[id]': 'wms_warehouse_locations',
  '/backend/wms/lot/[id]': 'wms_inventory_lots',
  '/backend/wms/sku/[id]': 'wms_inventory_lots',
}

const db = new pg.Client({ connectionString: process.env.DATABASE_URL })
await db.connect()
const one = async (sql) => (await db.query(sql)).rows[0]
const company = await one("select id, tenant_id from organizations where slug = 'acme-corp'")
const NO_RECORD = '00000000-0000-4000-8000-000000000000'
const variant = await one('select id, product_id from catalog_product_variants limit 1')
const offer = await one('select id, channel_id from catalog_product_offers limit 1')
const link = await one('select slug from checkout_links limit 1')

async function resolve(pattern) {
  if (!pattern.includes('[')) return pattern
  let url = pattern.replace('[orgSlug]', 'acme-corp')
  if (variant) url = url.replace('[productId]', variant.product_id).replace('[variantId]', variant.id)
  if (offer) url = url.replace('[channelId]', offer.channel_id).replace('[offerId]', offer.id)
  if (pattern === '/pay/[slug]' && link) url = url.replace('[slug]', link.slug)
  if (pattern.startsWith('/backend/entities/system/')) url = url.replace('[entityId]', 'customers:customer_person_profile')
  if (pattern.startsWith('/backend/entities/user/')) url = url.replace('[entityId]', 'user:supplier')
  if (pattern === '/backend/integrations/[id]') url = url.replace('[id]', 'gateway_stripe')
  const from = TABLES[pattern]
  if (from) {
    const scope = from === 'tenants' ? `id = '${company.tenant_id}'` : from === 'organizations' ? `id = '${company.id}'` : from === 'feature_toggles' ? 'true' : `tenant_id = '${company.tenant_id}'`
    const column = pattern.includes('/wms/sku/') ? 'catalog_variant_id as id' : pattern.includes('[recordId]') ? 'entity_record_id as id' : 'id'
    const row = await one(`select ${column} from ${from} ${from.includes(' where ') ? 'and' : 'where'} ${scope} limit 1`).catch(() => null)
    if (row) url = url.replace(/\[(id|recordId)\]/, row.id)
  }
  return url
}

const targets = []
for (const pattern of [...patterns].sort()) {
  if (only && !pattern.startsWith(only)) continue
  // Without a sample record we still open the page with an id that doesn't exist. It should say so politely.
  const url = await resolve(pattern)
  const missing = url.includes('[')
  targets.push({ pattern, url: url.replace(/\[[^\]]+\]/g, NO_RECORD), missing })
}
await db.end()

fs.mkdirSync(shots, { recursive: true })
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
const size = phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }

const signIn = await browser.newContext({ viewport: size })
const loginPage = await signIn.newPage()
await loginPage.goto(`${base}/login`, { waitUntil: 'networkidle' })
await loginPage.fill('input[name="email"]', process.env.OM_EMAIL || 'superadmin@acme.com')
await loginPage.fill('input[name="password"]', process.env.OM_PASSWORD || 'secret')
await loginPage.press('input[name="password"]', 'Enter')
await loginPage.waitForURL(/\/backend/, { timeout: 60000 })
const storageState = await signIn.storageState()
await signIn.close()

// A portal customer, so the customer pages open signed in.
let portalState
if (process.env.PORTAL_EMAIL) {
  const portal = await browser.newContext({ viewport: size })
  const login = await portal.request.post(`${base}/api/customer_accounts/login`, { data: { email: process.env.PORTAL_EMAIL, password: process.env.PORTAL_PASSWORD, tenantId: company.tenant_id } })
  if (!login.ok()) throw new Error(`portal sign in failed: ${login.status()}`)
  portalState = await portal.storageState()
  await portal.close()
}

const results = []
const queue = [...targets]
async function worker() {
  const signedIn = await browser.newContext({ viewport: size, storageState })
  const visitor = await browser.newContext({ viewport: size })
  const customer = await browser.newContext({ viewport: size, storageState: portalState })
  while (queue.length) {
    const target = queue.shift()
    const portalPage = target.pattern.startsWith('/[orgSlug]/portal') && !/login|signup|reset|magic|verify|invite/.test(target.pattern)
    const context = target.pattern.startsWith('/backend') ? signedIn : portalPage ? customer : visitor
    const page = await context.newPage()
    const errors = []
    const badCalls = []
    page.on('pageerror', (error) => errors.push(String(error.message).slice(0, 200)))
    page.on('response', (response) => {
      if (response.status() >= 400 && response.url().startsWith(base) && response.request().resourceType() !== 'document') {
        badCalls.push(`${response.status()} ${response.request().method()} ${response.url().slice(base.length).split('?')[0]}`)
      }
    })
    const row = { ...target, status: 'ok' }
    try {
      const response = await page.goto(base + target.url, { waitUntil: 'load', timeout: 45000 })
      row.http = response?.status()
      await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {})
      const text = (await page.locator('body').innerText()).trim()
      row.finalUrl = page.url().slice(base.length)
      row.textLength = text.length
      row.overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      const crash = target.pattern !== '/docs/api' && text.match(target.missing ? /Application error/i : /Application error|Something went wrong|This page could not be found|Internal Server Error/i)
      if (row.http >= 500 || (row.http >= 400 && !target.missing)) row.status = `http-${row.http}`
      else if (crash) row.status = `message: ${crash[0]}`
      else if (text.length < 20) row.status = 'blank'
      else if (portalPage && portalState && row.finalUrl.includes('/portal/login')) row.status = 'sent-to-portal-login'
      else if (target.pattern.startsWith('/backend') && row.finalUrl.startsWith('/login')) row.status = 'sent-to-login'
      const name = target.pattern.replace(/^\//, '').replace(/[^a-zA-Z0-9]+/g, '_')
      await page.screenshot({ path: path.join(shots, `${name}.jpg`), type: 'jpeg', quality: 60 })
    } catch (error) {
      row.status = `failed: ${String(error.message).split('\n')[0].slice(0, 160)}`
    }
    row.pageErrors = [...new Set(errors)]
    row.badCalls = [...new Set(badCalls)]
    results.push(row)
    await page.close()
  }
  await signedIn.close()
  await visitor.close()
  await customer.close()
}
await Promise.all(Array.from({ length: workers }, worker))
await browser.close()

const all = [...results].sort((a, b) => a.pattern.localeCompare(b.pattern))
const out = path.join(root, `tests/clone/results-${phone ? 'phone' : 'desktop'}.json`)
fs.writeFileSync(out, JSON.stringify(all, null, 2))
const bad = results.filter((row) => row.status !== 'ok')
const noisy = results.filter((row) => row.status === 'ok' && !row.missing && (row.pageErrors.length || row.badCalls.length))
console.log(`${results.length} opened, ${results.length - bad.length} ok, ${bad.length} failed, ${noisy.length} ok with errors underneath, ${results.filter((row) => row.missing).length} opened without a real record, ${results.filter((row) => row.overflow > 4).length} wider than the screen`)
for (const row of bad) console.log(`FAIL ${row.pattern} -> ${row.status}`)
for (const row of noisy) console.log(`NOTE ${row.pattern} -> ${[...row.pageErrors, ...row.badCalls].join(' | ').slice(0, 220)}`)
process.exitCode = bad.length ? 1 : 0
