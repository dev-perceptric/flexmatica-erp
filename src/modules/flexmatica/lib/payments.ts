import type { EntityManager } from '@mikro-orm/postgresql'
import { escapeLikePattern } from '@open-mercato/shared/lib/db/escapeLikePattern'
import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { customersOfOrders } from '../../../lib/customers'
import type { Resolver } from '../../../lib/commandScope'
import type { Reach } from '../../../lib/http'
import { readPage, type Page } from '../../../lib/lists'
import { PurchasingPayment } from '../../purchasing/data/entities'
import type { PaymentDirection, PaymentSummary } from '../types'

export const SORT_COLUMNS = { day: 'x.day', amount: 'x.amount' } as const

export type PaymentQuery = {
  page: number
  pageSize: number
  search?: string
  direction?: PaymentDirection
  sortField: keyof typeof SORT_COLUMNS
  sortDir: 'asc' | 'desc'
}

type Row = {
  id: string
  direction: PaymentDirection
  shown_day: string
  document_id: string | null
  document_number: string | null
  supplier: string | null
  method: string | null
  reference: string | null
  amount: string
  refunded: string
  currency: string
}

// Payments that failed or were canceled moved no money, and neither did an authorization that nobody captured.
const PAYMENTS = `
  select p.id, p.tenant_id, p.organization_id, 'received' as direction, p.created_at,
    (coalesce(p.received_at, p.captured_at, p.created_at) at time zone 'UTC')::date as day,
    o.id as document_id, o.order_number as document_number, null as supplier, m.name as method, p.payment_reference as reference,
    case when p.captured_amount > 0 then p.captured_amount else p.amount end as amount, p.refunded_amount as refunded, p.currency_code as currency
  from sales_payments p
  left join sales_orders o on o.id = p.order_id and o.tenant_id = p.tenant_id and o.organization_id = p.organization_id and o.deleted_at is null
  left join sales_payment_methods m on m.id = p.payment_method_id and m.tenant_id = p.tenant_id
  where p.deleted_at is null and lower(coalesce(p.status, '')) not in ('failed', 'canceled', 'cancelled')
    and (p.captured_amount > 0 or (p.amount > 0 and lower(coalesce(p.status, '')) not in ('pending', 'authorized')))
  union all
  select p.id, p.tenant_id, p.organization_id, 'paid', p.created_at, p.paid_on, b.id, b.number, s.name, null, null, p.amount, 0, b.currency_code
  from purchasing_payments p
  join purchasing_bills b on b.id = p.bill_id and b.tenant_id = p.tenant_id and b.organization_id = p.organization_id and b.deleted_at is null
  join purchasing_suppliers s on s.id = b.supplier_id and s.tenant_id = b.tenant_id
  where p.deleted_at is null`

/** References of payments to suppliers are encrypted, so SQL can't read them. */
async function referencesOf(ctx: Resolver, tenantId: string, ids: string[]): Promise<Map<string, string | null>> {
  if (!ids.length) return new Map()
  const payments = await findWithDecryption(ctx.resolve<EntityManager>('em').fork(), PurchasingPayment, { id: { $in: ids }, tenantId }, {}, { tenantId, organizationId: null })
  return new Map(payments.map((payment) => [payment.id, payment.reference ?? null]))
}

/** Money that came in from customers and went out to suppliers. */
export async function listPayments(ctx: Resolver, reach: Reach, { page, pageSize, search, direction, sortField, sortDir }: PaymentQuery): Promise<Page<PaymentSummary>> {
  const like = search ? `%${escapeLikePattern(search)}%` : null
  const found = await readPage<Row>(ctx, reach, {
    from: `select p.*, to_char(p.day, 'YYYY-MM-DD') as shown_day from (${PAYMENTS}) p`,
    where: [
      ...(direction ? [['x.direction = ?', direction] as [string, ...unknown[]]] : []),
      ...(like ? [['(x.document_number ilike ? or x.reference ilike ? or x.supplier ilike ?)', like, like, like] as [string, ...unknown[]]] : []),
    ],
    orderBy: `${SORT_COLUMNS[sortField]} ${sortDir}, x.created_at desc, x.id`,
    page,
    pageSize,
  })
  const [customers, references] = await Promise.all([
    customersOfOrders(ctx, reach.tenantId, found.items.flatMap((row) => (row.direction === 'received' && row.document_id ? [row.document_id] : []))),
    referencesOf(ctx, reach.tenantId, found.items.flatMap((row) => (row.direction === 'paid' ? [row.id] : []))),
  ])
  return {
    ...found,
    items: found.items.map((row) => ({
      id: row.id,
      direction: row.direction,
      day: row.shown_day,
      document: row.document_id && row.document_number ? { id: row.document_id, number: row.document_number } : null,
      party: row.supplier ?? (row.document_id ? customers.get(row.document_id) ?? null : null),
      method: row.method,
      reference: row.reference ?? references.get(row.id) ?? null,
      amount: String(row.amount),
      refunded: String(row.refunded),
      currency: row.currency,
    })),
  }
}
