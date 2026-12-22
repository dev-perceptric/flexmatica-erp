import type { EntityManager } from '@mikro-orm/postgresql'
import { isCancelledOrderStatus } from '@open-mercato/core/modules/sales/lib/orderCancellationGuard'
import type { Resolver } from './details'
import type { OrderRef } from './sync'

const emOf = (ctx: Resolver) => ctx.resolve<EntityManager>('em').fork()

/** The order an invoice was made from, also when Open Mercato has not tied the two together yet. */
const ORDER_OF_INVOICE = `coalesce(i.order_id::text, i.metadata->'invoicing'->>'orderId')`
const IS_ACTIVE = `i.deleted_at is null and i.metadata->'invoicing'->>'canceledAt' is null`

/** What active credit notes take off invoice `i`. */
export const CREDITED = `coalesce((
  select sum(c.grand_total_gross_amount) from sales_credit_memos c
  where c.invoice_id = i.id and c.deleted_at is null and c.metadata->'invoicing'->>'canceledAt' is null
), 0)`
const CREDITED_NET = CREDITED.replace('grand_total_gross_amount', 'grand_total_net_amount')

type Row = { order_id: string; organization_id: string }
const toRefs = (rows: Row[], tenantId: string): OrderRef[] =>
  rows.map((row) => ({ orderId: row.order_id, organizationId: row.organization_id, tenantId }))

export async function ordersOfPayment(ctx: Resolver, paymentId: string, tenantId: string): Promise<OrderRef[]> {
  const rows = await emOf(ctx).execute<Row[]>(
    `select distinct o.id as order_id, o.organization_id
     from sales_payments p
     left join sales_payment_allocations a on a.payment_id = p.id
     left join sales_invoices i on i.id = a.invoice_id
     join sales_orders o on o.id in (p.order_id, a.order_id, i.order_id) and o.tenant_id = p.tenant_id
     where p.id = ? and p.tenant_id = ?`,
    [paymentId, tenantId],
  )
  return toRefs(rows, tenantId)
}

export async function ordersOfInvoice(ctx: Resolver, invoiceId: string, tenantId: string): Promise<OrderRef[]> {
  const rows = await emOf(ctx).execute<Row[]>(
    `select o.id as order_id, o.organization_id from sales_invoices i
     join sales_orders o on o.id::text = ${ORDER_OF_INVOICE} and o.tenant_id = i.tenant_id and o.organization_id = i.organization_id
     where i.id = ? and i.tenant_id = ?`,
    [invoiceId, tenantId],
  )
  return toRefs(rows, tenantId)
}

/**
 * Ties invoices and their lines to the order. Open Mercato 0.10.1 checks the order when an invoice is created, then
 * saves the invoice without it, because its code sets `orderId` and the record's field is called `order`.
 *
 * Lines of canceled and deleted invoices are untied, because Open Mercato refuses to undo changes to an order while
 * an invoice line points at it.
 */
export async function tieToOrder(tx: EntityManager, { orderId, tenantId, organizationId }: OrderRef): Promise<void> {
  await tx.execute(
    `update sales_invoices set order_id = ?
     where order_id is null and metadata->'invoicing'->>'orderId' = ? and tenant_id = ? and organization_id = ?`,
    [orderId, orderId, tenantId, organizationId],
  )
  await tx.execute(
    `update sales_invoice_lines l set order_line_id = wanted.order_line_id
     from (
       select il.id, case when ${IS_ACTIVE} then ol.id end as order_line_id
       from sales_invoices i
       join sales_invoice_lines il on il.invoice_id = i.id
       left join sales_order_lines ol on ol.order_id = i.order_id
         and ol.id::text = i.metadata->'invoicing'->'orderLines'->>il.line_number::text
       where i.order_id = ? and i.tenant_id = ? and i.organization_id = ? and i.metadata->'invoicing'->'orderLines' is not null
     ) wanted
     where l.id = wanted.id and l.order_line_id is distinct from wanted.order_line_id`,
    [orderId, tenantId, organizationId],
  )
}

/** The number of an invoice on this order that still counts, if there is one. */
export async function activeInvoiceNumber(ctx: Resolver, orderId: string, tenantId: string, exceptId?: string): Promise<string | null> {
  const [row] = await emOf(ctx).execute<Array<{ invoice_number: string }>>(
    `select i.invoice_number from sales_invoices i
     where ${ORDER_OF_INVOICE} = ? and i.tenant_id = ? and ${IS_ACTIVE} and i.id is distinct from ?::uuid
     order by i.created_at limit 1`,
    [orderId, tenantId, exceptId ?? null],
  )
  return row?.invoice_number ?? null
}

export async function isOrderCanceled(ctx: Resolver, orderId: string, tenantId: string): Promise<boolean> {
  const [order] = await emOf(ctx).execute<Array<{ status: string | null }>>(
    'select status from sales_orders where id = ? and tenant_id = ?',
    [orderId, tenantId],
  )
  return isCancelledOrderStatus(order?.status)
}

/** When an invoice was canceled, as saved now. Null for an active invoice. */
export async function canceledAtOf(ctx: Resolver, invoiceId: string, tenantId: string): Promise<string | null> {
  const [invoice] = await emOf(ctx).execute<Array<{ canceled_at: string | null }>>(
    `select metadata->'invoicing'->>'canceledAt' as canceled_at from sales_invoices where id = ? and tenant_id = ?`,
    [invoiceId, tenantId],
  )
  return invoice?.canceled_at ?? null
}

export async function ordersOfCreditNote(ctx: Resolver, creditNoteId: string, tenantId: string): Promise<OrderRef[]> {
  const rows = await emOf(ctx).execute<Row[]>(
    `select o.id as order_id, o.organization_id from sales_credit_memos c
     left join sales_invoices i on i.id = c.invoice_id
     join sales_orders o on o.id::text = coalesce(c.order_id::text, ${ORDER_OF_INVOICE}) and o.tenant_id = c.tenant_id and o.organization_id = c.organization_id
     where c.id = ? and c.tenant_id = ?`,
    [creditNoteId, tenantId],
  )
  return toRefs(rows, tenantId)
}

export type Standing = {
  id: string
  number: string
  orderId: string | null
  organizationId: string
  canceled: boolean
  /** Still on the invoice after its active credit notes. */
  left: { net: string; gross: string }
  /** What the order comes to now. Null when the order is gone. */
  order: { net: string; gross: string } | null
}

/** Compares an invoice, less its credit notes, to its order. */
export async function standingOf(ctx: Resolver, invoiceId: string, tenantId: string): Promise<Standing | null> {
  const [row] = await emOf(ctx).execute<Array<{
    id: string; invoice_number: string; organization_id: string; order_id: string | null; canceled: boolean
    left_net: string; left_gross: string; order_net: string | null; order_gross: string | null
  }>>(
    `select i.id, i.invoice_number, i.organization_id, o.id as order_id, i.metadata->'invoicing'->>'canceledAt' is not null as canceled,
       (i.grand_total_net_amount - ${CREDITED_NET})::text as left_net, (i.grand_total_gross_amount - ${CREDITED})::text as left_gross,
       o.grand_total_net_amount::text as order_net, o.grand_total_gross_amount::text as order_gross
     from sales_invoices i
     left join sales_orders o on o.id::text = ${ORDER_OF_INVOICE} and o.tenant_id = i.tenant_id and o.organization_id = i.organization_id and o.deleted_at is null
     where i.id = ? and i.tenant_id = ? and i.deleted_at is null`,
    [invoiceId, tenantId],
  )
  if (!row) return null
  return {
    id: row.id,
    number: row.invoice_number,
    orderId: row.order_id,
    organizationId: row.organization_id,
    canceled: row.canceled,
    left: { net: row.left_net, gross: row.left_gross },
    order: row.order_net !== null && row.order_gross !== null ? { net: row.order_net, gross: row.order_gross } : null,
  }
}

/** The number of a credit note that still counts against this invoice, if there is one. */
export async function activeCreditNoteNumber(ctx: Resolver, invoiceId: string, tenantId: string): Promise<string | null> {
  const [row] = await emOf(ctx).execute<Array<{ credit_memo_number: string }>>(
    `select credit_memo_number from sales_credit_memos
     where invoice_id = ? and tenant_id = ? and deleted_at is null and metadata->'invoicing'->>'canceledAt' is null
     order by created_at limit 1`,
    [invoiceId, tenantId],
  )
  return row?.credit_memo_number ?? null
}

/** The credit note as saved now: which invoice it belongs to, how much it is, and whether it was canceled. */
export async function creditNoteState(ctx: Resolver, id: string, tenantId: string): Promise<{ invoiceId: string | null; gross: string; canceledAt: string | null; followsOrder: boolean } | null> {
  const [row] = await emOf(ctx).execute<Array<{ invoice_id: string | null; gross: string; canceled_at: string | null; follows: boolean }>>(
    `select invoice_id, grand_total_gross_amount::text as gross, metadata->'invoicing'->>'canceledAt' as canceled_at,
       coalesce((metadata->'invoicing'->>'followsOrder')::boolean, false) as follows
     from sales_credit_memos where id = ? and tenant_id = ? and deleted_at is null`,
    [id, tenantId],
  )
  return row ? { invoiceId: row.invoice_id, gross: row.gross, canceledAt: row.canceled_at, followsOrder: row.follows } : null
}
