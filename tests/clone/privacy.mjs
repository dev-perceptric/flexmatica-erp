// Tries to read and change one company's data while signed in as another company.
// Usage: node tests/clone/privacy.mjs --other admin@other.test --other-password ...
// Company A is the sample company. Company B must be created first with `yarn mercato auth setup`.
import fs from 'node:fs'
import path from 'node:path'
import pg from 'pg'
import { base, call, signIn } from './lib.mjs'

const args = process.argv.slice(2)
const valueOf = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const a = await signIn('admin@acme.com')
const b = await signIn(valueOf('--other', 'admin@other.test'), valueOf('--other-password', 'secret'))
const staff = await signIn('employee@acme.com')
if (a.tenantId === b.tenantId) throw new Error('both sign-ins belong to the same company')

const db = new pg.Client({ connectionString: process.env.DATABASE_URL })
await db.connect()
const { rows: tables } = await db.query(`select table_name from information_schema.columns c join information_schema.tables t using (table_schema, table_name)
  where table_schema='public' and column_name in ('id','tenant_id') and table_type='BASE TABLE' group by 1 having count(*)=2 order by 1`)
const idsByTable = {}
const owned = new Map()
for (const { table_name: table } of tables) {
  const { rows } = await db.query(`select id::text from "${table}" where tenant_id::text=$1 limit 3000`, [a.tenantId])
  if (!rows.length) continue
  idsByTable[table] = rows.map((row) => row.id)
  for (const row of rows) owned.set(row.id, table)
}
owned.set(a.tenantId, 'tenants')
owned.set(a.organizationId, 'organizations')

const generated = path.resolve(import.meta.dirname, '../../.mercato/generated')
const source = fs.readFileSync(path.join(generated, 'api-route-metadata.generated.ts'), 'utf8')
const routes = [...source.matchAll(/path: "([^"]+)",\s+methods: \[([^\]]*)\]/g)].map((match) => ({ path: match[1], methods: match[2].replace(/["\s]/g, '').split(',').filter(Boolean) }))
const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g

async function read(session, url, extra = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    const response = await fetch(base + url, { headers: { authorization: `Bearer ${session.token}`, ...extra }, signal: controller.signal })
    return { status: response.status, text: await response.text() }
  } catch (error) {
    return { status: 0, text: '', error: String(error.name) }
  } finally { clearTimeout(timer) }
}

const jobs = []
for (const route of routes.filter((item) => item.methods.includes('GET'))) {
  if (!route.path.includes('[')) {
    jobs.push(`/api${route.path}?page=1&pageSize=100`)
    jobs.push(`/api${route.path}?page=1&pageSize=100&tenantId=${a.tenantId}&organizationId=${a.organizationId}`)
    continue
  }
  if ((route.path.match(/\[/g) ?? []).length > 1) continue
  const words = route.path.split('/').filter((part) => part && !part.startsWith('[')).join('_').replace(/-/g, '_').split('_').map((word) => word.replace(/ies$/, 'y').replace(/s$/, ''))
  const best = Object.keys(idsByTable).map((table) => ({ table, score: words.filter((word) => table.includes(word)).length })).sort((x, y) => y.score - x.score).slice(0, 4).filter((item) => item.score)
  for (const { table } of best) jobs.push(`/api${route.path.replace(/\[[^\]]+\]/, idsByTable[table][0])}`)
}

// Third way in: pretend to have picked company A in the top bar.
const fakeChoice = { cookie: `om_selected_tenant=${a.tenantId}; om_selected_org=${a.organizationId}` }
for (const url of [...jobs]) if (!url.includes('tenantId=')) jobs.push(`${url}#fake`)

const leaks = []
const broken = []
const statuses = {}
const queue = [...jobs]
await Promise.all(Array.from({ length: 8 }, async () => {
  while (queue.length) {
    const url = queue.shift()
    const answer = await read(b, url.replace('#fake', ''), url.endsWith('#fake') ? fakeChoice : {})
    statuses[answer.status] = (statuses[answer.status] ?? 0) + 1
    if (answer.status >= 500) broken.push(`${answer.status} ${url} ${answer.text.slice(0, 140)}`)
    if (answer.status !== 200) continue
    const asked = new Set(url.match(uuid) ?? [])
    const found = [...new Set(answer.text.match(uuid) ?? [])].filter((id) => owned.has(id) && !asked.has(id))
    if (found.length) leaks.push({ url, found: found.slice(0, 5).map((id) => `${owned.get(id)}:${id}`) })
  }
}))

// The same list as company A, to prove these endpoints do return data to the right owner.
const important = ['/api/customers/people', '/api/customers/companies', '/api/customers/deals', '/api/catalog/products', '/api/sales/orders', '/api/sales/quotes', '/api/sales/invoices', '/api/wms/warehouses', '/api/wms/inventory/balances', '/api/entities/records?entityId=user:supplier']
const control = []
for (const url of important) {
  const query = url.includes('?') ? '&page=1&pageSize=5' : '?page=1&pageSize=5'
  const mine = await call(a, 'GET', url + query)
  const theirs = await call(b, 'GET', url + query)
  control.push({ url, owner: mine.body?.items?.length ?? mine.status, other: theirs.body?.items?.length ?? theirs.status })
}

// Try to change and delete company A's records as company B.
const targets = [
  ['/api/customers/companies', "customer_entities where kind='company'", { displayName: 'Hacked' }],
  ['/api/customers/people', "customer_entities where kind='person'", { displayName: 'Hacked' }],
  ['/api/customers/deals', 'customer_deals', { title: 'Hacked' }],
  ['/api/catalog/products', 'catalog_products', { title: 'Hacked' }],
  ['/api/sales/orders', 'sales_orders', { comments: 'Hacked' }],
  ['/api/sales/quotes', 'sales_quotes', { comments: 'Hacked' }],
  ['/api/sales/invoices', 'sales_invoices', { invoiceNumber: 'Hacked' }],
  ['/api/wms/warehouses', 'wms_warehouses', { name: 'Hacked' }],
]
const writes = []
for (const [url, from, change] of targets) {
  const where = `${from}${from.includes(' where ') ? ' and' : ' where'} tenant_id=$1`
  const table = from.split(' ')[0]
  const { rows } = await db.query(`select id from ${where} and deleted_at is null limit 1`, [a.tenantId])
  if (!rows[0]) { writes.push({ url, note: 'no record to try' }); continue }
  const before = (await db.query(`select md5(t::text) as h from ${table} t where id=$1`, [rows[0].id])).rows[0].h
  const spoof = { tenantId: a.tenantId, organizationId: a.organizationId }
  const put = await call(b, 'PUT', url, { id: rows[0].id, ...change, ...spoof })
  const plain = await call(b, 'PUT', url, { id: rows[0].id, ...change })
  const picked = await call(b, 'PUT', url, { id: rows[0].id, ...change }, fakeChoice)
  const del = await call(b, 'DELETE', `${url}?id=${rows[0].id}`, { id: rows[0].id, ...spoof })
  const after = (await db.query(`select md5(t::text) as h from ${table} t where id=$1`, [rows[0].id])).rows[0]?.h
  writes.push({ url, put: put.status, putPlain: plain.status, putFakeChoice: picked.status, delete: del.status, unchanged: before === after })
}

// Prove company B can really use these screens for its own data. Otherwise 'refused' would mean nothing.
const ownWork = []
const mine = { tenantId: b.tenantId, organizationId: b.organizationId }
for (const [url, create, change] of [
  ['/api/customers/companies', { displayName: 'Own Company' }, { displayName: 'Own Company 2' }],
  ['/api/catalog/products', { title: 'Own Product', sku: `OWN-${Date.now()}`, description: 'A plain product that company B adds to prove its own access works as expected here.' }, { title: 'Own Product 2' }],
  ['/api/wms/warehouses', { name: 'Own Warehouse', code: `OWN${Date.now()}`, isActive: true }, { name: 'Own Warehouse 2' }],
  ['/api/sales/orders', { currencyCode: 'USD', lines: [{ name: 'Own line', quantity: 1, currencyCode: 'USD', unitPriceNet: 1, unitPriceGross: 1 }] }, { comments: 'Own note' }],
]) {
  const made = await call(b, 'POST', url, { ...create, ...mine })
  const id = made.body?.id ?? made.body?.entityId ?? made.body?.orderId
  const edit = await call(b, 'PUT', url, { id, ...change })
  ownWork.push({ url, create: made.status, edit: edit.status })
}

// A low-permission staff account must not reach admin areas.
const staffChecks = []
for (const url of ['/api/auth/users', '/api/auth/roles', '/api/api_keys/keys', '/api/directory/tenants', '/api/customer_accounts/admin/users', '/api/integrations']) {
  staffChecks.push({ url, status: (await call(staff, 'GET', `${url}?page=1&pageSize=5`)).status })
}
await db.end()

const changed = writes.filter((item) => item.unchanged === false)
const report = { ranAt: new Date().toISOString(), requests: jobs.length, statuses, companyRecordsWatched: owned.size, leaks, broken, ownWork, control, writes, staffChecks }
fs.writeFileSync(path.resolve(import.meta.dirname, 'results-privacy.json'), JSON.stringify(report, null, 2))
console.log(`${jobs.length} reads as company B, watching ${owned.size} of company A's records. Answers: ${JSON.stringify(statuses)}`)
console.log(`${leaks.length} answers contained company A data`)
for (const leak of leaks) console.log(`LEAK ${leak.url} -> ${leak.found.join(', ')}`)
console.table(control)
console.table(writes)
console.table(ownWork)
for (const line of broken) console.log(`ERROR ${line}`)
console.table(staffChecks)
process.exitCode = leaks.length || changed.length ? 1 : 0
