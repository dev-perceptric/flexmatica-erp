import type { EntityManager } from '@mikro-orm/postgresql'
import { SalesChannel } from '@open-mercato/core/modules/sales/data/entities'
import { minus, placesOf, plus } from '../../../lib/amounts'
import { customersOfOrders } from '../../../lib/customers'
import type { Column, Note, Report, ReportRow } from '../types'
import { customerPages } from './customerPages'
import { share, sum, type Ask } from './report'

export type SalesGroup = 'date' | 'customer' | 'product' | 'channel'
export type SalesQuery = { from: string; to: string; tz: string; by: SalesGroup }

/**
 * Orders that count as sales: confirmed, or already shipped or invoiced. Drafts, orders waiting for approval and
 * canceled orders don't. Amounts turn into the company's currency at the rate of that day, or the nearest one.
 */
const SOLD = `sold as (
  select o.id, o.tenant_id, o.organization_id, o.customer_entity_id, o.channel_id, o.grand_total_net_amount as net, o.grand_total_gross_amount as gross,
    coalesce(o.placed_at, o.created_at) as placed_at, (coalesce(o.placed_at, o.created_at) at time zone p.tz)::date as day,
    case when o.currency_code = p.currency then 1 else (
      select q.rate from (
        select e.rate, e.date from exchange_rates e where e.tenant_id = p.tenant_id and e.organization_id = p.organization_id
          and e.is_active and e.deleted_at is null and e.rate > 0 and e.from_currency_code = o.currency_code and e.to_currency_code = p.currency
        union all
        select 1 / e.rate, e.date from exchange_rates e where e.tenant_id = p.tenant_id and e.organization_id = p.organization_id
          and e.is_active and e.deleted_at is null and e.rate > 0 and e.from_currency_code = p.currency and e.to_currency_code = o.currency_code
      ) q order by q.date <= coalesce(o.placed_at, o.created_at) desc, abs(extract(epoch from q.date - coalesce(o.placed_at, o.created_at))) limit 1
    ) end as rate
  from p join sales_orders o on o.tenant_id = p.tenant_id and o.organization_id = p.organization_id
  where o.deleted_at is null and coalesce(lower(o.status), '') not in ('canceled', 'cancelled')
    and (coalesce(lower(o.status), 'draft') not in ('draft', 'pending_approval', 'rejected', 'sent')
      or exists (select 1 from sales_shipments s where s.order_id = o.id and s.deleted_at is null)
      or exists (select 1 from sales_invoices i where i.order_id = o.id and i.deleted_at is null and i.metadata->'invoicing'->>'canceledAt' is null))
    and (coalesce(o.placed_at, o.created_at) at time zone p.tz)::date between p.from_day and p.to_day
)`

/**
 * What was sold on every line, less what came back, with the average cost on the day of the order. Goods that came
 * back damaged are gone, so they still count as a cost.
 */
const LINES = `lines as (
  select s.id as order_id, l.product_variant_id as variant_id, l.product_id,
    (l.total_net_amount - back.net) * s.rate as net,
    (l.quantity - back.quantity) * u.units as quantity,
    (l.quantity - back.quantity + back.damaged) * u.units * cost.average as cost,
    case when cost.average is null then (l.total_net_amount - back.net) * s.rate else 0 end as uncosted
  from sold s
  join sales_order_lines l on l.order_id = s.id and l.deleted_at is null
  cross join lateral (select coalesce(nullif(l.normalized_quantity, 0) / nullif(l.quantity, 0), 1) as units) u
  cross join lateral (
    select coalesce(sum(abs(r.total_net_amount)), 0) as net, coalesce(sum(r.quantity_returned), 0) as quantity,
      coalesce(sum(case when c.id is null then 0 else greatest(r.quantity_returned - coalesce((
        select sum((e->>'restocked')::numeric) from jsonb_array_elements(c.lines) e where e->>'returnLineId' = r.id::text), 0), 0) end), 0) as damaged
    from sales_return_lines r
    join sales_returns h on h.id = r.return_id and h.deleted_at is null
    left join stock_return_checks c on c.return_id = r.return_id and c.tenant_id = s.tenant_id and c.organization_id = s.organization_id
    where r.order_line_id = l.id and r.deleted_at is null
  ) back
  left join lateral (
    select e.average_after as average from purchasing_cost_entries e
    where e.tenant_id = s.tenant_id and e.organization_id = s.organization_id and e.variant_id = l.product_variant_id and e.voided_at is null
    order by e.created_at <= s.placed_at desc, abs(extract(epoch from e.created_at - s.placed_at)), e.id desc limit 1
  ) cost on true
  where s.rate is not null
)`

type Totals = { orders: string; net: string; gross: string; cost: string; uncosted: string }
type OrderGroup = Totals & { key: string | null; latest: string }
type ProductGroup = Omit<Totals, 'gross'> & { variant_id: string | null; product_id: string | null; title: string | null; name: string | null; sku: string | null; quantity: string }

const KEYS: Record<Exclude<SalesGroup, 'product'>, string> = { date: '', customer: 's.customer_entity_id::text', channel: 's.channel_id::text' }

function run<Row>({ visit, scope, currency, query }: Ask<SalesQuery>, sql: string): Promise<Row[]> {
  return visit.ctx.container.resolve<EntityManager>('em').fork().execute<Row[]>(
    `with p as (select ?::uuid as tenant_id, ?::uuid as organization_id, ?::text as currency, ?::text as tz, ?::date as from_day, ?::date as to_day), ${SOLD}, ${LINES} ${sql}`,
    [scope.tenantId, scope.organizationId, currency, query.tz, query.from, query.to],
  )
}

const orderGroups = (ask: Ask<SalesQuery>, key: string) => {
  const places = placesOf(ask.currency)
  return run<OrderGroup>(ask, `select ${key} as key, count(*)::text as orders, (array_agg(s.id order by s.placed_at desc))[1] as latest,
      round(sum(s.net * s.rate), ${places})::text as net, round(sum(s.gross * s.rate), ${places})::text as gross,
      round(coalesce(sum(k.cost), 0), ${places})::text as cost, round(coalesce(sum(k.uncosted), 0), ${places})::text as uncosted
    from sold s left join (select order_id, sum(cost) as cost, sum(uncosted) as uncosted from lines group by order_id) k on k.order_id = s.id
    where s.rate is not null group by 1`)
}

const productGroups = (ask: Ask<SalesQuery>) => {
  const places = placesOf(ask.currency)
  return run<ProductGroup>(ask, `select k.variant_id, k.product_id, p.title, v.name, v.sku, k.orders::text, k.quantity::text, k.net::text, k.cost::text, k.uncosted::text
    from (select variant_id, product_id, count(distinct order_id) as orders, sum(quantity) as quantity, round(sum(net), ${places}) as net,
        round(coalesce(sum(cost), 0), ${places}) as cost, round(sum(uncosted), ${places}) as uncosted from lines group by 1, 2) k
    left join catalog_products p on p.id = k.product_id
    left join catalog_product_variants v on v.id = k.variant_id`)
}

/** Every day or month between two dates, so a month without sales shows up as zero. */
function datesBetween(from: string, to: string, daily: boolean): string[] {
  const dates: string[] = []
  const cursor = new Date(`${daily ? from : `${from.slice(0, 7)}-01`}T00:00:00Z`)
  while (cursor.toISOString().slice(0, 10) <= to) {
    dates.push(cursor.toISOString().slice(0, daily ? 10 : 7))
    if (daily) cursor.setUTCDate(cursor.getUTCDate() + 1)
    else cursor.setUTCMonth(cursor.getUTCMonth() + 1)
  }
  return dates
}

const DAY = 24 * 60 * 60 * 1000
/** A short period is shown by day, a long one by month. */
const isDaily = ({ from, to }: SalesQuery): boolean => (Date.parse(to) - Date.parse(from)) / DAY < 45

type Line = Totals & { id: string; name: string; sku?: string | null; quantity?: string; href?: string }
type Result = { lines: Line[]; totals: Totals; daily: boolean; notes: Note[] }

const EMPTY: Totals = { orders: '0', net: '0', gross: '0', cost: '0', uncosted: '0' }
const totalOf = (groups: Totals[]): Totals => ({
  orders: sum(groups.map((group) => group.orders)),
  net: sum(groups.map((group) => group.net)),
  gross: sum(groups.map((group) => group.gross)),
  cost: sum(groups.map((group) => group.cost)),
  uncosted: sum(groups.map((group) => group.uncosted)),
})
const largestFirst = (left: Line, right: Line) => Number(right.net) - Number(left.net) || left.name.localeCompare(right.name)

async function linesOf(ask: Ask<SalesQuery>, daily: boolean, groups: OrderGroup[]): Promise<Line[]> {
  const { visit: { ctx, translate }, scope, query } = ask
  const container = ctx.container
  if (query.by === 'date') {
    const byDate = new Map(groups.map((group) => [group.key, group]))
    return datesBetween(query.from, query.to, daily).map((date) => ({ ...EMPTY, ...byDate.get(date), id: date, name: date }))
  }
  if (query.by === 'customer') {
    const [names, pages] = await Promise.all([
      customersOfOrders(container, scope.tenantId, groups.map((group) => group.latest)),
      customerPages(ask.visit, scope, groups.map((group) => group.key)),
    ])
    return groups.map((group) => ({
      ...group,
      id: group.key ?? 'none',
      name: (group.key && names.get(group.latest)) || translate('reports.groups.noCustomer', 'No customer record'),
      href: pages.get(group.key ?? ''),
    })).sort(largestFirst)
  }
  const channels = await container.resolve<EntityManager>('em').fork().find(SalesChannel, { ...scope, id: { $in: groups.flatMap(({ key }) => key ?? []) } })
  const names = new Map(channels.map((channel) => [channel.id, channel.name]))
  return groups.map((group) => ({ ...group, id: group.key ?? 'none', name: (group.key && names.get(group.key)) || translate('reports.groups.noChannel', 'No sales channel') })).sort(largestFirst)
}

/** Products, plus one row for what belongs to whole orders. That way the rows add up to the total of the orders. */
async function productLines(ask: Ask<SalesQuery>, totals: Totals): Promise<Line[]> {
  const { translate } = ask.visit
  const products = (await productGroups(ask)).map((row): Line => ({
    ...row,
    gross: '0',
    id: `${row.variant_id ?? ''}:${row.product_id ?? ''}`,
    name: row.title ? (row.name && row.name !== row.title ? `${row.title}, ${row.name}` : row.title) : translate('reports.groups.typedIn', 'Non-catalog items'),
    href: row.product_id && row.title ? `/backend/catalog/products/${row.product_id}` : undefined,
  })).sort(largestFirst)
  const rest = minus(totals.net, sum(products.map((product) => product.net)))
  if (Number(rest) === 0) return products
  return [...products, { ...EMPTY, orders: '', id: 'rest', name: translate('reports.groups.wholeOrder', 'Shipping, fees and order discounts'), net: rest }]
}

async function salesOf(ask: Ask<SalesQuery>): Promise<Result> {
  const { query, visit: { translate } } = ask
  const daily = isDaily(query)
  const key = query.by === 'customer' || query.by === 'channel' ? KEYS[query.by] : `to_char(s.day, '${daily ? 'YYYY-MM-DD' : 'YYYY-MM'}')`
  const [groups, unrated] = await Promise.all([
    orderGroups(ask, key),
    run<{ count: string }>(ask, 'select count(*)::text as count from sold where rate is null'),
  ])
  const totals = totalOf(groups)
  const missing = Number(unrated[0].count)
  return {
    totals,
    daily,
    lines: query.by === 'product' ? await productLines(ask, totals) : await linesOf(ask, daily, groups),
    notes: missing ? [{
      text: translate('reports.notes.noRate', 'Excluded because there is no exchange rate for the currency: {count} orders.', { count: missing }),
      link: { href: '/backend/exchange-rates', label: translate('reports.notes.addRate', 'Add an exchange rate') },
    }] : [],
  }
}

function groupColumns({ query, visit: { translate } }: Ask<SalesQuery>, daily: boolean): Column[] {
  if (query.by === 'date') return [daily ? { key: 'name', label: translate('reports.fields.day', 'Day'), kind: 'day' } : { key: 'name', label: translate('reports.fields.month', 'Month'), kind: 'month' }]
  if (query.by === 'customer') return [{ key: 'name', label: translate('reports.fields.customer', 'Customer'), kind: 'text' }]
  if (query.by === 'channel') return [{ key: 'name', label: translate('reports.fields.channel', 'Sales channel'), kind: 'text' }]
  return [
    { key: 'name', label: translate('reports.fields.product', 'Product'), kind: 'text' },
    { key: 'sku', label: translate('reports.fields.sku', 'SKU'), kind: 'text' },
    { key: 'quantity', label: translate('reports.fields.quantity', 'Quantity'), kind: 'quantity' },
  ]
}

export async function salesReport(ask: Ask<SalesQuery>): Promise<Report> {
  const { translate } = ask.visit
  const { lines, totals, daily, notes } = await salesOf(ask)
  const net = translate('reports.fields.net', 'Net sales (excl. tax)')
  const orders = translate('reports.fields.orders', 'Orders')
  const withTax = ask.query.by !== 'product'
  return {
    currency: ask.currency,
    figures: [
      { key: 'net', label: net, kind: 'money', value: totals.net },
      { key: 'orders', label: orders, kind: 'quantity', value: totals.orders },
      { key: 'average', label: translate('reports.fields.averageOrder', 'Average order value (excl. tax)'), kind: 'money', value: Number(totals.orders) ? String(Number(totals.net) / Number(totals.orders)) : null },
      { key: 'gross', label: translate('reports.fields.gross', 'Gross sales (incl. tax)'), kind: 'money', value: totals.gross },
    ],
    columns: [
      ...groupColumns(ask, daily),
      { key: 'net', label: net, kind: 'money' },
      ...(withTax ? [
        { key: 'tax', label: translate('reports.fields.tax', 'Tax'), kind: 'money' } as const,
        { key: 'gross', label: translate('reports.fields.gross', 'Gross sales (incl. tax)'), kind: 'money' } as const,
      ] : []),
      { key: 'orders', label: orders, kind: 'quantity' },
    ],
    rows: lines.map((line): ReportRow => ({
      id: line.id,
      href: line.href,
      values: { name: line.name, sku: line.sku ?? null, quantity: line.quantity ?? null, orders: line.orders || null, net: line.net, ...(withTax ? { tax: minus(line.gross, line.net), gross: line.gross } : {}) },
    })),
    total: lines.length,
    notes,
  }
}

const profitOf = ({ net, uncosted, cost }: Totals): string => minus(minus(net, uncosted), cost)

export async function profitReport(ask: Ask<SalesQuery>): Promise<Report> {
  const { translate } = ask.visit
  const { lines, totals, daily, notes } = await salesOf(ask)
  const incomplete = lines.some((line) => Number(line.uncosted) !== 0)
  const labels = {
    net: translate('reports.fields.net', 'Net sales (excl. tax)'),
    uncosted: translate('reports.fields.uncosted', 'Sales without unit cost'),
    cost: translate('reports.fields.cost', 'Cost of goods sold'),
    profit: translate('reports.fields.profit', 'Gross profit'),
    margin: translate('reports.fields.margin', 'Gross margin'),
  }
  const profit = profitOf(totals)
  return {
    currency: ask.currency,
    figures: [
      { key: 'net', label: labels.net, kind: 'money', value: totals.net },
      ...(incomplete ? [{ key: 'uncosted', label: labels.uncosted, kind: 'money', value: totals.uncosted } as const] : []),
      { key: 'cost', label: labels.cost, kind: 'money', value: totals.cost },
      { key: 'profit', label: labels.profit, kind: 'money', value: profit },
      { key: 'margin', label: labels.margin, kind: 'percent', value: share(profit, plus(profit, totals.cost)) },
    ],
    columns: [
      ...groupColumns(ask, daily),
      { key: 'net', label: labels.net, kind: 'money' },
      ...(incomplete ? [{ key: 'uncosted', label: labels.uncosted, kind: 'money' } as const] : []),
      { key: 'cost', label: labels.cost, kind: 'money' },
      { key: 'profit', label: labels.profit, kind: 'money' },
      { key: 'margin', label: labels.margin, kind: 'percent' },
    ],
    rows: lines.map((line): ReportRow => {
      // Without any cost the profit is not zero, it is unknown.
      const unknown = Number(line.uncosted) !== 0 && line.uncosted === line.net
      const earned = profitOf(line)
      return {
        id: line.id,
        href: line.href,
        values: {
          name: line.name,
          sku: line.sku ?? null,
          quantity: line.quantity ?? null,
          net: line.net,
          uncosted: line.uncosted,
          cost: unknown ? null : line.cost,
          profit: unknown ? null : earned,
          margin: unknown ? null : share(earned, plus(earned, line.cost)),
        },
      }
    }),
    total: lines.length,
    notes: [
      ...notes,
      ...(incomplete ? [{
        text: translate('reports.notes.noCost', 'Some products sold have no unit cost, so their sales are excluded from gross profit.'),
        link: { href: '/backend/product-costs', label: translate('reports.notes.addCosts', 'Set unit costs') },
      }] : []),
    ],
  }
}
