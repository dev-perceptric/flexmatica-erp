import type { EntityManager } from '@mikro-orm/postgresql'
import { Organization } from '@open-mercato/core/modules/directory/data/entities'
import { SalesCreditMemo, SalesCreditMemoLine, SalesInvoice, SalesOrderLine } from '@open-mercato/core/modules/sales/data/entities'
import type { CommandBus, CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { escapeLikePattern } from '@open-mercato/shared/lib/db/escapeLikePattern'
import { decimalToString, subtractDecimals, sumDecimals, toDecimal } from '@open-mercato/shared/lib/decimal'
import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import type { Reach } from '../../../lib/http'
import { withOrderLock } from '../../../lib/orderLock'
import type { CreditNoteDocument, CreditNoteList, CreditNoteSummary } from '../types'
import { issueDay } from './company'
import { creditLines, type ReturnedItem } from './credits'
import { readDetails, seal, unseal, withDetails, type Resolver, type Scope } from './details'
import { standingOf, type Standing } from './links'
import { readSettings } from './settings'

type Translate = (key: string, fallback?: string, params?: Record<string, string | number>) => string

/** How far the order has dropped below the invoice and its credit notes. Null when there is nothing to credit. */
export function creditableOf({ left, order, canceled }: Pick<Standing, 'left' | 'order' | 'canceled'>): { net: string; gross: string } | null {
  if (canceled || !order) return null
  const gross = subtractDecimals(left.gross, order.gross)
  if (gross.lt(0.005)) return null
  return { net: decimalToString(subtractDecimals(left.net, order.net)), gross: decimalToString(gross) }
}

/** Goods returned after the invoice was made that no active credit note covers yet. */
async function returnedItems(em: EntityManager, invoice: SalesInvoice, orderId: string, scope: Scope): Promise<ReturnedItem[]> {
  const rows = await em.execute<Array<{ return_id: string; order_line_id: string; quantity: string; unit_net: string; unit_gross: string; net: string; gross: string }>>(
    `select r.id as return_id, l.order_line_id, l.quantity_returned::text as quantity, l.unit_price_net::text as unit_net, l.unit_price_gross::text as unit_gross,
       abs(l.total_net_amount)::text as net, abs(l.total_gross_amount)::text as gross
     from sales_returns r
     join sales_return_lines l on l.return_id = r.id and l.deleted_at is null
     where r.order_id = ? and r.tenant_id = ? and r.organization_id = ? and r.deleted_at is null and r.created_at > ?
       and not exists (
         select 1 from sales_credit_memos c
         where c.invoice_id = ? and c.deleted_at is null and c.metadata->'invoicing'->>'canceledAt' is null
           and c.metadata->'invoicing'->'returnIds' @> to_jsonb(r.id::text)
       )
     order by r.created_at, l.created_at, l.id`,
    [orderId, scope.tenantId, scope.organizationId, invoice.createdAt, invoice.id],
  )
  const lines = rows.length
    ? await findWithDecryption(em.fork(), SalesOrderLine, { id: { $in: rows.map((row) => row.order_line_id) }, ...scope }, {}, scope)
    : []
  return rows.map((row) => {
    const line = lines.find((entry) => entry.id === row.order_line_id)
    const sku = line?.catalogSnapshot?.sku ?? (line?.catalogSnapshot?.variant as { sku?: unknown } | undefined)?.sku
    return {
      returnId: row.return_id,
      name: line?.name ?? null,
      sku: typeof sku === 'string' && sku ? sku : null,
      unit: line?.quantityUnit ?? null,
      quantity: row.quantity,
      unitNet: row.unit_net,
      unitGross: row.unit_gross,
      taxRate: line?.taxRate ?? '0',
      net: row.net,
      gross: row.gross,
    }
  })
}

/** Credits exactly what the order has dropped by since it was invoiced. */
export async function createCreditNote(
  { invoiceId, today, note, reach }: { invoiceId: string; today?: string; note?: string; reach: Reach },
  ctx: CommandRuntimeContext,
  translate: Translate,
) {
  const services: Resolver = ctx.container
  const missing = () => new CrudHttpError(404, { error: translate('invoicing.errors.notFound', 'We could not find this invoice.') })
  const found = await standingOf(services, invoiceId, reach.tenantId)
  if (!found || (reach.organizationIds && !reach.organizationIds.includes(found.organizationId))) throw missing()

  return withOrderLock(services, `invoicing:${found.orderId ?? invoiceId}`, async () => {
    const em = services.resolve<EntityManager>('em').fork()
    const scope: Scope = { tenantId: reach.tenantId, organizationId: found.organizationId }
    const [standing, invoice] = await Promise.all([
      standingOf(services, invoiceId, reach.tenantId),
      em.findOne(SalesInvoice, { id: invoiceId, ...scope, deletedAt: null }),
    ])
    if (!standing || !invoice) throw missing()
    const amount = creditableOf(standing)
    if (!amount || !standing.orderId) {
      throw new CrudHttpError(422, { error: translate('invoicing.errors.nothingToCredit', 'There is nothing to credit. The order does not come to less than this invoice.') })
    }
    const returned = await returnedItems(em.fork(), invoice, standing.orderId, scope)
    const lines = creditLines(returned, amount)
    const details = readDetails(invoice.metadata)
    const input = {
      ...scope,
      orderId: standing.orderId,
      invoiceId,
      issueDate: issueDay(today),
      currencyCode: invoice.currencyCode,
      lines: lines.map((line, index) => ({ ...line, lineNumber: index + 1, currencyCode: invoice.currencyCode })),
      subtotalNetAmount: amount.net,
      subtotalGrossAmount: amount.gross,
      taxTotalAmount: decimalToString(subtractDecimals(amount.gross, amount.net)),
      grandTotalNetAmount: amount.net,
      grandTotalGrossAmount: amount.gross,
      metadata: withDetails(null, {
        orderId: standing.orderId,
        orderNumber: details.orderNumber,
        returnIds: [...new Set(returned.map((item) => item.returnId))],
        followsOrder: true,
        // Sealed for the same company already, so it can be copied as it is.
        billTo: details.billTo,
        ...(note ? await seal(services, scope, { note }) : {}),
      }),
    }
    return ctx.container.resolve<CommandBus>('commandBus').execute<typeof input, { creditMemoId: string }>('sales.credit_memos.create', {
      input,
      ctx: { ...ctx, selectedOrganizationId: scope.organizationId },
    })
  })
}

type Row = {
  id: string
  organization_id: string
  credit_memo_number: string
  invoice_id: string | null
  invoice_number: string | null
  order_id: string | null
  order_number: string | null
  issue_day: string | null
  currency_code: string
  net: string
  total: string
  metadata: Record<string, unknown> | null
  updated_at: string | Date
  matches: string
}

export type CreditNoteQuery = { page: number; pageSize: number; search?: string; invoiceId?: string }

async function readRows(ctx: Resolver, reach: Reach, filter: { sql: string; params: unknown[] }, tail: { sql: string; params: unknown[] }): Promise<Row[]> {
  const { tenantId, organizationIds } = reach
  if (organizationIds && !organizationIds.length) return []
  const companies = organizationIds ? ` and c.organization_id in (${organizationIds.map(() => '?').join(', ')})` : ''
  return ctx.resolve<EntityManager>('em').fork().execute<Row[]>(
    `select c.id, c.organization_id, c.credit_memo_number, c.invoice_id, i.invoice_number, o.id as order_id, o.order_number,
       to_char(c.issue_date at time zone 'UTC', 'YYYY-MM-DD') as issue_day, c.currency_code,
       c.grand_total_net_amount::text as net, c.grand_total_gross_amount::text as total, c.metadata, c.updated_at, count(*) over () as matches
     from sales_credit_memos c
     left join sales_invoices i on i.id = c.invoice_id and i.tenant_id = c.tenant_id and i.organization_id = c.organization_id
     left join sales_orders o on o.id = c.order_id and o.tenant_id = c.tenant_id and o.organization_id = c.organization_id
     where c.tenant_id = ? and c.deleted_at is null${companies}${filter.sql} ${tail.sql}`,
    [tenantId, ...(organizationIds ?? []), ...filter.params, ...tail.params],
  )
}

async function summaryOf(ctx: Resolver, tenantId: string, row: Row) {
  const details = readDetails(row.metadata)
  const { billTo, note } = await unseal(ctx, { tenantId, organizationId: row.organization_id }, details)
  const summary: CreditNoteSummary = {
    id: row.id,
    number: row.credit_memo_number,
    canceled: Boolean(details.canceledAt),
    invoiceId: row.invoice_id,
    invoiceNumber: row.invoice_number,
    orderId: row.order_id,
    orderNumber: row.order_number ?? details.orderNumber ?? null,
    customerName: billTo?.name ?? null,
    issueDate: row.issue_day,
    currency: row.currency_code,
    total: row.total,
    updatedAt: new Date(row.updated_at).toISOString(),
  }
  return { summary, billTo, note }
}

export async function listCreditNotes(ctx: Resolver, reach: Reach, query: CreditNoteQuery): Promise<CreditNoteList> {
  const filters: Array<[string, ...unknown[]]> = []
  if (query.invoiceId) filters.push([' and c.invoice_id = ?', query.invoiceId])
  if (query.search) {
    const term = `%${escapeLikePattern(query.search)}%`
    filters.push([' and (c.credit_memo_number ilike ? or i.invoice_number ilike ? or o.order_number ilike ?)', term, term, term])
  }
  const where = { sql: filters.map(([sql]) => sql).join(''), params: filters.flatMap(([, ...params]) => params) }
  const page = (number: number) => readRows(ctx, reach, where, {
    sql: 'order by c.issue_date desc nulls last, c.created_at desc, c.id limit ? offset ?',
    params: [query.pageSize, (number - 1) * query.pageSize],
  })
  const rows = await page(query.page)
  const total = Number(rows[0]?.matches ?? (query.page > 1 ? (await page(1))[0]?.matches : 0) ?? 0)
  const items = await Promise.all(rows.map(async (row) => (await summaryOf(ctx, reach.tenantId, row)).summary))
  return { items, total, page: query.page, pageSize: query.pageSize, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) }
}

export async function readCreditNote(ctx: Resolver, reach: Reach, id: string): Promise<CreditNoteDocument | null> {
  const [row] = await readRows(ctx, reach, { sql: ' and c.id = ?', params: [id] }, { sql: 'limit 1', params: [] })
  if (!row) return null
  const scope: Scope = { tenantId: reach.tenantId, organizationId: row.organization_id }
  const em = ctx.resolve<EntityManager>('em').fork()
  const [lines, company, settings, { summary, billTo, note }] = await Promise.all([
    em.find(SalesCreditMemoLine, { creditMemo: row.id, ...scope }, { orderBy: { lineNumber: 'asc' } }),
    em.fork().findOne(Organization, { id: row.organization_id }),
    readSettings(ctx, scope),
    summaryOf(ctx, reach.tenantId, row),
  ])
  return {
    creditNote: {
      ...summary,
      billTo: billTo ?? { name: null, contact: null, email: null, address: null },
      note,
      linesTotal: lines.length ? decimalToString(sumDecimals(lines.map((line) => line.totalNetAmount))) : row.net,
      tax: decimalToString(toDecimal(row.total).minus(row.net)),
    },
    lines: lines.map((line) => ({
      id: line.id,
      name: line.name ?? null,
      sku: line.sku ?? null,
      description: line.description ?? null,
      quantity: line.quantity,
      unit: line.quantityUnit ?? null,
      unitPrice: line.unitPriceNet,
      discount: '0',
      taxRate: line.taxRate,
      amount: line.totalNetAmount,
    })),
    seller: { ...settings, businessName: settings.businessName || (company?.name ?? '') },
  }
}

export async function findCreditNote(ctx: Resolver, reach: Reach, id: string): Promise<SalesCreditMemo | null> {
  return ctx.resolve<EntityManager>('em').fork().findOne(SalesCreditMemo, {
    id,
    tenantId: reach.tenantId,
    deletedAt: null,
    ...(reach.organizationIds ? { organizationId: { $in: reach.organizationIds } } : {}),
  })
}
