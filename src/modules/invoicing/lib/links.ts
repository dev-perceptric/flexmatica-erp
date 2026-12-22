import type { EntityManager } from '@mikro-orm/postgresql'
import { SalesInvoice } from '@open-mercato/core/modules/sales/data/entities'
import { readDetails, type Resolver } from './details'
import type { OrderRef } from './sync'

const emOf = (ctx: Resolver) => ctx.resolve<EntityManager>('em').fork()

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
    'select order_id, organization_id from sales_invoices where id = ? and tenant_id = ? and order_id is not null',
    [invoiceId, tenantId],
  )
  return toRefs(rows, tenantId)
}

/**
 * Ties an invoice and its lines to the order. Open Mercato 0.10.1 checks the order when an invoice is created, then
 * saves the invoice without it, because its code sets `orderId` and the record's field is called `order`.
 */
export async function linkToOrder(ctx: Resolver, invoiceId: string, tenantId: string): Promise<void> {
  await emOf(ctx).transactional(async (tx) => {
    const invoice = await tx.findOne(SalesInvoice, { id: invoiceId, tenantId })
    const { orderId, orderLines } = readDetails(invoice?.metadata)
    if (!orderId) return
    await tx.execute(
      `update sales_invoices i set order_id = o.id from sales_orders o
       where i.id = ? and o.id = ? and o.tenant_id = i.tenant_id and o.organization_id = i.organization_id`,
      [invoiceId, orderId],
    )
    for (const [lineNumber, orderLineId] of Object.entries(orderLines ?? {})) {
      await tx.execute(
        `update sales_invoice_lines l set order_line_id = s.id from sales_order_lines s
         where l.invoice_id = ? and l.line_number = ? and s.id = ? and s.order_id = ? and s.tenant_id = l.tenant_id`,
        [invoiceId, Number(lineNumber), orderLineId, orderId],
      )
    }
  })
}

/** The number of an invoice on this order that still counts, if there is one. */
export async function activeInvoiceNumber(ctx: Resolver, orderId: string, tenantId: string, exceptId?: string): Promise<string | null> {
  const [row] = await emOf(ctx).execute<Array<{ invoice_number: string }>>(
    `select invoice_number from sales_invoices
     where order_id = ? and tenant_id = ? and deleted_at is null and metadata->'invoicing'->>'canceledAt' is null
       and id is distinct from ?::uuid
     order by created_at limit 1`,
    [orderId, tenantId, exceptId ?? null],
  )
  return row?.invoice_number ?? null
}
