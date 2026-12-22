import type { EntityManager } from '@mikro-orm/postgresql'
import { Organization } from '@open-mercato/core/modules/directory/data/entities'
import { SalesInvoiceLine, SalesOrder } from '@open-mercato/core/modules/sales/data/entities'
import { isCancelledOrderStatus } from '@open-mercato/core/modules/sales/lib/orderCancellationGuard'
import { escapeLikePattern } from '@open-mercato/shared/lib/db/escapeLikePattern'
import { decimalToString, subtractDecimals, sumDecimals } from '@open-mercato/shared/lib/decimal'
import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import type { Reach } from '../../../lib/http'
import type { BillTo, InvoiceDocument, InvoiceList, InvoiceStatus, InvoiceSummary } from '../types'
import { billToOf } from './create'
import { creditableOf, listCreditNotes } from './creditNotes'
import { readDetails, unseal, type InvoiceDetails, type Resolver } from './details'
import { CREDITED } from './links'
import { readSettings } from './settings'
import { sharePathOf } from './share'

export const SORT_COLUMNS = {
  number: 'i.invoice_number',
  issueDate: 'i.issue_date',
  dueDate: 'i.due_date',
  total: 'i.grand_total_gross_amount',
  due: 'i.outstanding_amount',
} as const

export type ListQuery = {
  page: number
  pageSize: number
  search?: string
  status?: InvoiceStatus
  orderId?: string
  sortField: keyof typeof SORT_COLUMNS
  sortDir: 'asc' | 'desc'
}

type Row = {
  id: string
  organization_id: string
  invoice_number: string
  order_id: string | null
  order_number: string | null
  order_total: string | null
  order_net: string | null
  order_received: string | null
  order_status: string | null
  customer_entity_id: string | null
  issue_day: string | null
  due_day: string | null
  currency_code: string
  net: string
  total: string
  credited: string
  paid: string
  due: string
  metadata: Record<string, unknown> | null
  updated_at: string | Date
  status: InvoiceStatus
  matches: string
}

// Half a cent left over from rounding does not keep an invoice open.
const STATUS = `case
  when i.metadata->'invoicing'->>'canceledAt' is not null then 'canceled'
  when i.credited > 0 and round(i.grand_total_gross_amount - i.credited, 2) <= 0 then 'credited'
  when round(i.outstanding_amount, 2) <= 0 then 'paid'
  when (i.due_date at time zone 'UTC')::date < (now() at time zone 'UTC')::date then 'overdue'
  when round(i.paid_total_amount, 2) > 0 then 'partly_paid'
  else 'unpaid' end`

async function readRows(ctx: Resolver, reach: Reach, filters: { sql: string; params: unknown[] }, tail: { sql: string; params: unknown[] }): Promise<Row[]> {
  const { tenantId, organizationIds } = reach
  if (organizationIds && !organizationIds.length) return []
  const companies = organizationIds ? ` and i.organization_id in (${organizationIds.map(() => '?').join(', ')})` : ''
  return ctx.resolve<EntityManager>('em').fork().execute<Row[]>(
    `select *, count(*) over () as matches from (
       select i.id, i.organization_id, i.invoice_number, i.order_id, i.currency_code, i.metadata, i.updated_at,
         i.issue_date, i.due_date, i.grand_total_gross_amount, i.outstanding_amount, i.created_at,
         o.order_number, o.grand_total_gross_amount::text as order_total, o.grand_total_net_amount::text as order_net,
         (o.paid_total_amount - o.refunded_total_amount)::text as order_received, o.status as order_status, o.customer_entity_id,
         to_char(i.issue_date at time zone 'UTC', 'YYYY-MM-DD') as issue_day,
         to_char(i.due_date at time zone 'UTC', 'YYYY-MM-DD') as due_day,
         i.grand_total_net_amount::text as net, i.grand_total_gross_amount::text as total,
         i.credited::text as credited, i.paid_total_amount::text as paid, i.outstanding_amount::text as due,
         ${STATUS} as status
       from (select i.*, ${CREDITED} as credited from sales_invoices i) i
       left join sales_orders o on o.id = i.order_id and o.tenant_id = i.tenant_id and o.organization_id = i.organization_id
       where i.tenant_id = ? and i.deleted_at is null${companies}
     ) i where true${filters.sql} ${tail.sql}`,
    [tenantId, ...(organizationIds ?? []), ...filters.params, ...tail.params],
  )
}

/** Invoices made through the API do not carry a customer, so theirs comes from the order. */
async function customersOf(ctx: Resolver, tenantId: string, rows: Row[]): Promise<Map<string, { billTo: BillTo | null; note: string | null; details: InvoiceDetails }>> {
  const missing = rows.filter((row) => row.order_id && !readDetails(row.metadata).billTo)
  const orders = missing.length
    ? await findWithDecryption(
        ctx.resolve<EntityManager>('em').fork(),
        SalesOrder,
        { id: { $in: missing.map((row) => row.order_id as string) }, tenantId },
        {},
        { tenantId, organizationId: null },
      )
    : []
  const entries = await Promise.all(rows.map(async (row) => {
    const details = readDetails(row.metadata)
    const open = await unseal(ctx, { tenantId, organizationId: row.organization_id }, details)
    const order = orders.find((entry) => entry.id === row.order_id)
    return [row.id, { details, note: open.note, billTo: open.billTo ?? (order ? billToOf(order) : null) }] as const
  }))
  return new Map(entries)
}

function orderChangeOf(row: Row, details: InvoiceDetails): InvoiceSummary['orderChange'] {
  if (row.status === 'canceled' || !row.order_id) return null
  if (isCancelledOrderStatus(row.order_status)) return 'canceled'
  if (!details.wholeOrder || row.order_total === null) return null
  const difference = subtractDecimals(row.order_total, subtractDecimals(row.total, row.credited))
  if (difference.abs().lt(0.005)) return null
  return difference.lt(0) ? 'lower' : 'higher'
}

/** What the customer paid above what the order comes to. Money that came in before the invoice counts too. */
function refundDueOf(row: Row, details: InvoiceDetails): string | null {
  if (row.status === 'canceled' || !details.wholeOrder || row.order_total === null || row.order_received === null) return null
  const extra = subtractDecimals(row.order_received, row.order_total)
  return extra.lt(0.005) ? null : decimalToString(extra)
}

const summaryOf = (row: Row, details: InvoiceDetails, customerName: string | null): InvoiceSummary => ({
  id: row.id,
  number: row.invoice_number,
  status: row.status,
  orderId: row.order_id,
  orderNumber: row.order_number ?? details.orderNumber ?? null,
  customerName,
  issueDate: row.issue_day,
  dueDate: row.due_day,
  currency: row.currency_code,
  total: row.total,
  credited: row.credited,
  paid: row.paid,
  due: row.due,
  orderChange: orderChangeOf(row, details),
  updatedAt: new Date(row.updated_at).toISOString(),
})

export async function listInvoices(ctx: Resolver, reach: Reach, query: ListQuery): Promise<InvoiceList> {
  const filters: Array<[string, ...unknown[]]> = []
  if (query.orderId) filters.push([' and i.order_id = ?', query.orderId])
  if (query.status) filters.push([' and i.status = ?', query.status])
  if (query.search) {
    const term = `%${escapeLikePattern(query.search)}%`
    filters.push([' and (i.invoice_number ilike ? or i.order_number ilike ?)', term, term])
  }
  const where = { sql: filters.map(([sql]) => sql).join(''), params: filters.flatMap(([, ...params]) => params) }
  const direction = query.sortDir === 'asc' ? 'asc nulls first' : 'desc nulls last'
  const page = (number: number) => readRows(ctx, reach, where, {
    sql: `order by ${SORT_COLUMNS[query.sortField]} ${direction}, i.created_at desc, i.id limit ? offset ?`,
    params: [query.pageSize, (number - 1) * query.pageSize],
  })
  const rows = await page(query.page)
  const total = Number(rows[0]?.matches ?? (query.page > 1 ? (await page(1))[0]?.matches : 0) ?? 0)
  const customers = await customersOf(ctx, reach.tenantId, rows)
  return {
    items: rows.map((row) => {
      const customer = customers.get(row.id)
      return summaryOf(row, customer?.details ?? {}, customer?.billTo?.name ?? null)
    }),
    total,
    page: query.page,
    pageSize: query.pageSize,
    totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
  }
}

export type OpenInvoice = Pick<InvoiceSummary, 'id' | 'number' | 'customerName' | 'issueDate' | 'dueDate' | 'currency' | 'due'> & { customerId: string | null }

/** Every invoice customers still have to pay something on, the oldest first. */
export async function listOpenInvoices(ctx: Resolver, reach: Reach): Promise<OpenInvoice[]> {
  const rows = await readRows(ctx, reach, { sql: ` and i.status in ('unpaid', 'partly_paid', 'overdue')`, params: [] }, { sql: 'order by i.due_date nulls last, i.created_at, i.id', params: [] })
  const customers = await customersOf(ctx, reach.tenantId, rows)
  return rows.map((row) => ({
    id: row.id,
    number: row.invoice_number,
    customerId: row.customer_entity_id,
    customerName: customers.get(row.id)?.billTo?.name ?? null,
    issueDate: row.issue_day,
    dueDate: row.due_day,
    currency: row.currency_code,
    due: row.due,
  }))
}

export async function readInvoice(ctx: Resolver, reach: Reach, id: string): Promise<InvoiceDocument | null> {
  const [row] = await readRows(ctx, reach, { sql: ' and i.id = ?', params: [id] }, { sql: 'limit 1', params: [] })
  if (!row) return null
  const scope = { tenantId: reach.tenantId, organizationId: row.organization_id }
  const em = ctx.resolve<EntityManager>('em').fork()
  const [lines, company, settings, customers, credits] = await Promise.all([
    em.find(SalesInvoiceLine, { invoice: row.id, ...scope }, { orderBy: { lineNumber: 'asc' } }),
    em.fork().findOne(Organization, { id: row.organization_id }),
    readSettings(ctx, scope),
    customersOf(ctx, reach.tenantId, [row]),
    listCreditNotes(ctx, reach, { invoiceId: row.id, page: 1, pageSize: 100 }),
  ])
  const { details, billTo, note } = customers.get(row.id) ?? { details: {}, billTo: null, note: null }
  const { customerName: _name, orderId, orderNumber, ...summary } = summaryOf(row, details, null)

  const linesTotal = decimalToString(sumDecimals(lines.map((line) => line.totalNetAmount)))
  const charges = details.charges ?? []
  const creditable = summary.orderChange === 'lower' && row.order_net !== null && row.order_total !== null
    ? creditableOf({ canceled: false, left: { net: row.net, gross: decimalToString(subtractDecimals(row.total, row.credited)) }, order: { net: row.order_net, gross: row.order_total } })
    : null
  const other = subtractDecimals(subtractDecimals(row.net, linesTotal), sumDecimals(charges.map((charge) => charge.amount)))
  return {
    invoice: {
      ...summary,
      billTo: billTo ?? { name: null, contact: null, email: null, address: null },
      note,
      linesTotal,
      tax: decimalToString(subtractDecimals(row.total, row.net)),
      creditable: creditable?.gross ?? null,
      refundDue: refundDueOf(row, details),
      sentAt: details.sentAt ?? null,
    },
    lines: lines.map((line) => ({
      id: line.id,
      name: line.name ?? null,
      sku: line.sku ?? null,
      description: line.description ?? null,
      quantity: line.quantity,
      unit: line.quantityUnit ?? null,
      unitPrice: line.unitPriceNet,
      discount: line.discountAmount,
      taxRate: line.taxRate,
      amount: line.totalNetAmount,
    })),
    // Whatever the rows do not explain is shown too, so the printed amounts always add up.
    charges: other.abs().lt(0.005) ? charges : [...charges, { kind: 'other', label: null, amount: decimalToString(other) }],
    creditNotes: credits.items,
    order: {
      id: orderId,
      organizationId: row.organization_id,
      number: orderNumber,
    },
    seller: { ...settings, businessName: settings.businessName || (company?.name ?? '') },
    sharePath: sharePathOf(row.id),
  }
}
