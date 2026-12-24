// Checks the menu, the extra features, the setup steps, the list of payments and the page a customer opens for a quote.
// Usage: node tests/clone/flexmatica.mjs   (needs the app running, and DATABASE_URL)
// Set OTHER_EMAIL and OTHER_PASSWORD to an admin of a second company to check that companies stay separate.
// Set AUTH_TOKEN_SECRET to the one the app runs with, so the script can make the link a customer gets by email.
import { createHmac, randomUUID } from 'node:crypto'
import pg from 'pg'
import { base, call, signIn } from './lib.mjs'
import { expect, ok, runCases, same, shop, show, tag } from './shop.mjs'

const [me, worker] = await Promise.all([signIn('admin@acme.com'), signIn('employee@acme.com')])
const other = process.env.OTHER_EMAIL ? await signIn(process.env.OTHER_EMAIL, process.env.OTHER_PASSWORD) : null
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 4 })
const s = shop(me)
const PARTS = '/api/flexmatica/parts'; const SETUP = '/api/flexmatica/setup'; const PAYMENTS = '/api/flexmatica/payments'
const refused = (response, status) => expect(response.status === status, `wanted ${status}, got ${show(response)}`)
const flat = (items) => items.flatMap((item) => [item, ...flat(item.children ?? [])])
const menu = async (session, language = 'en') => ok(await call(session, 'GET', '/api/flexmatica/menu', undefined, { cookie: `locale=${language}` })).body
// The answer has the settings pages between the groups too. The app shows those in the settings only.
const groupsOf = (nav) => nav.groups.filter((group) => group.items.some((item) => (item.pageContext ?? 'main') === 'main')).map((group) => group.name)
const linksOf = ({ groups, settingsSections }) => new Set([...groups, ...settingsSections].flatMap((group) => flat(group.items)).map((item) => item.href))
const turn = async (session, part, on) => ok(await call(session, 'PUT', PARTS, { part, on })).body.parts
const MENU = ['Sales', 'Purchasing', 'Inventory', 'Products', 'Customers', 'Billing and payments', 'Reports', 'Accounting', 'Approvals']
const EXTRAS = {
  warehouse_details: '/backend/wms/asns', staff: '/backend/staff/teams', time_tracking: '/backend/staff/time-tracking', resources: '/backend/resources/resources', documents: '/backend/documents',
  payment_links: '/backend/checkout/pay-links', customer_portal: '/backend/customer_accounts/users', messages: '/backend/messages', phone_calls: '/backend/phone_calls', automations: '/backend/definitions',
  ai: '/backend/inbox-ops', warranty: '/backend/warranty_claims', eudr: '/backend/eudr', technical: '/backend/config/system-status',
}
const secret = process.env.AUTH_TOKEN_SECRET
const linkFor = async (quoteId, { status = 'sent', validUntil = new Date(Date.now() + 5 * 86_400_000) } = {}) => {
  const token = randomUUID()
  await db.query('update sales_quotes set acceptance_token = $2, status = $3, valid_until = $4 where id = $1', [quoteId, createHmac('sha256', secret).update(token).digest('hex'), status, validUntil])
  return token
}
const makeQuote = async (name) => {
  const item = await s.product(name)
  const customer = ok(await call(me, 'POST', '/api/customers/companies', { ...s.scope, displayName: `${name} buyer ${tag}`, primaryEmail: `${name.toLowerCase()}-${tag}@example.com` })).body
  const body = await s.post('/api/sales/quotes', { ...s.scope, currencyCode: 'USD', customerEntityId: customer.entityId ?? customer.id, comments: 'Only for the team', lines: [{ kind: 'product', productId: item.product, productVariantId: item.variant, name: `Lamp ${tag}`, quantity: 3, currencyCode: 'USD', unitPriceNet: 20, unitPriceGross: 22, taxRate: 10 }] })
  return body.quoteId ?? body.id
}
const openQuote = (token, session = null) => call(session, 'GET', `/api/flexmatica/quotes/${token}`)

const cases = {
  'The menu has the agreed parts, in order, and additional modules stay out until someone turns them on': async () => {
    for (const part of Object.keys(EXTRAS)) await turn(me, part, false)
    const nav = await menu(me)
    expect(JSON.stringify(groupsOf(nav)) === JSON.stringify(MENU), JSON.stringify(groupsOf(nav)))
    const links = linksOf(nav)
    for (const [part, link] of Object.entries(EXTRAS)) expect(!links.has(link), `${part} shows although it is off`)
    for (const link of ['/backend/wms/inventory', '/backend/receiving', '/backend/payments', '/backend/config/features', '/backend/config/sales', '/backend/audit-logs', '/backend/integrations']) expect(links.has(link), `${link} is missing`)
    expect(![...links].some((link) => link.endsWith('/create')), `a page for a new record is in the menu: ${[...links].filter((link) => link.endsWith('/create'))}`)
    const settings = nav.settingsSections.map((section) => section.label)
    expect(JSON.stringify(settings) === JSON.stringify(['Company', 'Users', 'Sales and catalog', 'Currencies', 'Custom fields', 'Integrations', 'Audit']), JSON.stringify(settings))
  },
  'Every extra feature can be turned on and off': async () => {
    for (const [part, link] of Object.entries(EXTRAS)) {
      expect((await turn(me, part, true)).includes(part), `${part} did not turn on`); expect(linksOf(await menu(me)).has(link), `${part} is on, but ${link} is not in the menu`)
      expect(!(await turn(me, part, false)).includes(part), `${part} did not turn off`); expect(!linksOf(await menu(me)).has(link), `${part} is off, but ${link} is still in the menu`)
    }
  },
  'Changes made at the same moment are all kept': async () => {
    const some = ['staff', 'resources', 'documents', 'messages', 'phone_calls', 'eudr']; const parts = async () => ok(await call(me, 'GET', PARTS)).body.parts
    await Promise.all(some.map((part) => turn(me, part, true))); const on = await parts(); expect(some.every((part) => on.includes(part)), `some were lost: ${on}`)
    await Promise.all(some.map((part) => turn(me, part, false))); const left = await parts(); expect(!some.some((part) => left.includes(part)), `some stayed: ${left}`)
  },
  'The AI buttons show only when the assistant is on': async () => {
    const mayAsk = async () => (await menu(me)).grantedFeatures.some((feature) => feature.startsWith('ai_assistant.'))
    await turn(me, 'ai', false); expect(!(await mayAsk()), 'the assistant is off, but its buttons show')
    await turn(me, 'ai', true); expect(await mayAsk(), 'the assistant is on, but its buttons are missing'); await turn(me, 'ai', false)
  },
  'Only people who may change the setup can turn features on, and unknown ones are refused': async () => {
    refused(await call(worker, 'PUT', PARTS, { part: 'eudr', on: true }), 403); refused(await call(worker, 'GET', PARTS), 403); refused(await call(worker, 'GET', SETUP), 403)
    refused(await call(null, 'GET', PARTS), 401)
    refused(await call(me, 'PUT', PARTS, { part: 'everything', on: true }), 400); refused(await call(me, 'PUT', PARTS, { part: 'eudr', on: true, organizationId: randomUUID() }), 400)
  },
  'Each company has its own extra features and setup steps': async () => {
    if (!other) return 'no second company'
    await turn(other, 'resources', false); await turn(me, 'resources', true)
    expect(!ok(await call(other, 'GET', PARTS)).body.parts.includes('resources'), 'the other company got it too'); expect(!linksOf(await menu(other)).has(EXTRAS.resources), 'it is in the menu of the other company')
    await turn(me, 'resources', false)
    ok(await call(other, 'PUT', SETUP, { hidden: false }))
    ok(await call(me, 'PUT', SETUP, { hidden: true })); expect(ok(await call(me, 'GET', SETUP)).body.hidden && !ok(await call(other, 'GET', SETUP)).body.hidden, 'hiding the steps reached the other company')
    ok(await call(me, 'PUT', SETUP, { hidden: false }))
  },
  'The setup steps look at what is there': async () => {
    const { hidden, steps } = ok(await call(me, 'PUT', SETUP, { hidden: false })).body
    expect(!hidden && steps.length === 6, JSON.stringify(steps))
    for (const id of ['place', 'product', 'customer', 'team', 'sale']) expect(steps.find((step) => step.id === id)?.done, `${id} should be done: ${JSON.stringify(steps)}`)
  },
  'The home page of a new user starts with what needs attention': async () => {
    if (!other) return
    await db.query('delete from dashboard_layouts where user_id = (select id from users where tenant_id = $1 and organization_id = $2 and id = $3)', [other.tenantId, other.organizationId, other.userId])
    const { items } = ok(await call(other, 'GET', '/api/dashboards/layout')).body.layout
    expect(items[0]?.widgetId === 'reports.dashboard.attention' && !items.some((item) => item.widgetId.startsWith('warranty')), JSON.stringify(items.map((item) => item.widgetId)))
  },
  'Someone limited to another company of the group works in that one only': async () => {
    const branch = ok(await call(me, 'POST', '/api/directory/organizations', { name: `Limited ${tag}`, parentId: me.organizationId })).body.id
    const user = await s.staff('Limited', ['invoicing.*', 'sales.*', 'purchasing.*'])
    ok(await call(me, 'PUT', '/api/auth/users/acl', { userId: user.userId, features: ['invoicing.*', 'sales.*', 'purchasing.*'], organizations: [branch] }))
    const URL = '/api/invoicing/settings'; const ours = ok(await call(me, 'GET', URL)).body
    const theirs = ok(await call(user, 'GET', URL)).body
    ok(await call(user, 'PUT', URL, { ...theirs, businessName: `Limited ${tag}` }))
    expect(ok(await call(user, 'GET', URL)).body.businessName === `Limited ${tag}` && JSON.stringify(ok(await call(me, 'GET', URL)).body) === JSON.stringify(ours), 'the settings of the main company changed')
    const id = ok(await call(user, 'POST', '/api/purchasing/suppliers', { name: `Limited ${tag}` })).body.id
    const { rows: [saved] } = await db.query('select organization_id from purchasing_suppliers where id = $1', [id]); expect(saved.organization_id === branch, 'the supplier went to the main company')
    refused(await call(user, 'POST', '/api/purchasing/suppliers', { name: `Lost ${tag}` }, { cookie: `om_selected_org=${me.organizationId}` }), 403)
  },
  'A key for another program can add records': async () => {
    const role = `Key ${tag}`; ok(await call(me, 'POST', '/api/auth/roles', { name: role })); const roleId = ok(await call(me, 'GET', `/api/auth/roles?search=${encodeURIComponent(role)}&page=1&pageSize=5`)).body.items[0].id
    ok(await call(me, 'PUT', '/api/auth/roles/acl', { roleId, features: ['purchasing.*', 'approvals.*'] }))
    const key = ok(await call(me, 'POST', '/api/api_keys/keys', { name: role, organizationId: me.organizationId, tenantId: me.tenantId, roles: [roleId] })).body
    const asKey = (method, path, body) => call(null, method, path, body, { 'x-api-key': key.secret })
    const supplierId = ok(await asKey('POST', '/api/purchasing/suppliers', { name: role })).body.id
    const order = ok(await asKey('POST', '/api/purchasing/orders', { supplierId, lines: [{ name: 'Tape', quantity: 1, unitCost: 1 }] })).body.id
    ok(await asKey('POST', `/api/purchasing/orders/${order}/status`, { step: 'place' })); ok(await asKey('GET', '/api/approvals/requests'))
  },
  'Menu names are in the language of the reader': async () => {
    for (const [language, words] of Object.entries({ de: ['Bestand', 'Rechnungen und Zahlungen'], es: ['Inventario', 'Facturación y pagos'], pl: ['Zapasy', 'Faktury i płatności'], ko: ['재고', '청구 및 결제'] })) {
      const names = groupsOf(await menu(me, language))
      for (const word of words) expect(names.includes(word), `${language}: ${JSON.stringify(names)}`)
    }
  },
  'Payments shows money from customers and to suppliers, and leaves out what never came in': async () => {
    const item = await s.product('Fpay'); const order = await s.order(item, 10)
    ok(await s.pay(order.id, 30, { paymentReference: `In ${tag}` })); ok(await s.pay(order.id, 7, { capturedAmount: 0, paymentReference: `Failed ${tag}`, statusEntryId: await s.statusId('payment', 'failed') }))
    const supplier = ok(await call(me, 'POST', '/api/purchasing/suppliers', { name: `Fpay supplier ${tag}` })).body.id
    const today = new Date().toISOString().slice(0, 10)
    const bill = ok(await call(me, 'POST', '/api/purchasing/bills', { supplierId: supplier, billedOn: today, dueOn: today, currencyCode: 'USD', lines: [{ name: 'Boxes', quantity: '2', unitCost: '10', taxRate: '0' }] })).body.id
    ok(await call(me, 'POST', `/api/purchasing/bills/${bill}/payments`, { amount: '12', paidOn: today, reference: `Out ${tag}` }))
    const find = async (query) => ok(await call(me, 'GET', `${PAYMENTS}?${new URLSearchParams(query)}`)).body
    const all = await find({ pageSize: 100 })
    const [money, spent] = [all.items.find((row) => row.reference === `In ${tag}`), all.items.find((row) => row.reference === `Out ${tag}`)]
    expect(money?.direction === 'received' && money.document?.id === order.id, `the received payment: ${JSON.stringify(money ?? all.items.slice(0, 3))}`); same(money.amount, 30, 'received')
    expect(spent?.direction === 'paid' && spent.document?.id === bill && spent.party === `Fpay supplier ${tag}` && spent.day === today, `the paid one: ${JSON.stringify(spent ?? all.items.slice(0, 3))}`); same(spent.amount, 12, 'paid')
    expect(!all.items.some((row) => row.reference === `Failed ${tag}`), 'a failed payment is in the list')
    expect((await find({ search: tag, direction: 'paid' })).items.every((row) => row.direction === 'paid'), 'the filter does not work')
    refused(await call(worker, 'GET', PAYMENTS), 403); refused(await call(me, 'GET', `${PAYMENTS}?direction=lost`), 400)
    if (other) expect(ok(await call(other, 'GET', `${PAYMENTS}?search=${tag}`)).body.total === 0, 'another company sees the payments')
  },
  'A customer sees the quote without an account, and nothing meant for the team': async () => {
    const token = await linkFor(await makeQuote('Fquote')); const response = ok(await openQuote(token)); const { quote, lines, seller, state } = response.body
    expect(state === 'open' && seller.businessName && quote.billTo.name === `Fquote buyer ${tag}`, JSON.stringify(response.body)); same(quote.total, 66, 'total'); same(quote.linesTotal, 60, 'before tax'); same(quote.tax, 6, 'tax')
    expect(lines.length === 1 && lines[0].name === `Lamp ${tag}`, JSON.stringify(lines))
    const text = JSON.stringify(response.body); for (const hidden of ['Only for the team', me.tenantId, me.organizationId, 'paymentInstructions']) expect(!text.includes(hidden), `the answer has ${hidden}`)
    expect(response.headers.get('cache-control')?.includes('no-store'), 'the answer may be stored')
    if (other) refused(await openQuote(token, other), 404)
  },
  'Accepting a quote makes an order, and afterwards the link says so': async () => {
    const token = await linkFor(await makeQuote('Faccept')); const accepted = ok(await call(null, 'POST', '/api/sales/quotes/accept', { token }, { origin: base })).body
    expect(accepted.orderNumber, JSON.stringify(accepted)); refused(await openQuote(token), 404)
  },
  'Old, canceled and made-up links are handled': async () => {
    const quote = await makeQuote('Fold')
    expect(ok(await openQuote(await linkFor(quote, { validUntil: new Date(Date.now() - 86_400_000) }))).body.state === 'expired', 'an old quote is still open')
    expect(ok(await openQuote(await linkFor(quote, { status: 'canceled' }))).body.state === 'closed', 'a canceled quote is still open')
    refused(await openQuote(randomUUID()), 404); refused(await openQuote('not-a-link'), 404); refused(await openQuote("' or 1=1 --"), 404)
  },
  'Pages of Open Mercato itself are gone, and its name is not on the pages people see first': async () => {
    const page = async (path) => { const response = await fetch(base + path); return { status: response.status, url: response.url, text: await response.text() } }
    for (const path of ['/terms', '/privacy', '/onboarding', '/start']) expect((await page(path)).status === 404, `${path} still opens`)
    const [home, icon, logo] = await Promise.all([page('/'), fetch(`${base}/favicon.ico`), page('/open-mercato.svg')])
    expect(home.url.endsWith('/login') && home.status === 200, `${home.url} ${home.status}`)
    expect(home.text.includes('Flexmatica') && !/<title>[^<]*Open Mercato/.test(home.text), 'the title is wrong'); expect(!/["'>]secret["'<]/.test(home.text), 'a password is on the page')
    expect(icon.ok && logo.text.includes('Flexmatica'), 'the logo or the tab icon is missing')
  },
}

expect(secret, 'Set AUTH_TOKEN_SECRET')
// These change what is in the menu of the same company, so they take turns.
const alone = Object.keys(cases).filter((name) => /menu has|turned on and off|Each company|AI buttons|same moment|setup steps look/.test(name))
await runCases(cases, { alone, done: () => db.end() })
