import type { EntityManager } from '@mikro-orm/postgresql'
import { SalesOrder, SalesOrderAdjustment, SalesOrderLine } from '@open-mercato/core/modules/sales/data/entities'
import type { CommandBus, CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { decimalToString, isZeroDecimal, toDecimal } from '@open-mercato/shared/lib/decimal'
import { findOneWithDecryption, findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import type { AddressValue } from '@open-mercato/ui/backend/detail/addressFormat'
import { withOrderLock } from '../../../lib/orderLock'
import type { BillTo, Charge } from '../types'
import { seal, withDetails, type Resolver, type Scope } from './details'
import { activeInvoiceNumber } from './links'
import { readSettings } from './settings'

type Translate = (key: string, fallback?: string, params?: Record<string, string | number>) => string
type Snapshot = Record<string, unknown> | null | undefined

const DAY = 24 * 60 * 60 * 1000
const textOf = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null)
const part = (value: Snapshot, key: string): Snapshot => (value?.[key] as Snapshot) ?? null

export function billToOf(order: Pick<SalesOrder, 'customerSnapshot' | 'billingAddressSnapshot' | 'shippingAddressSnapshot'>): BillTo {
  const customer = part(order.customerSnapshot, 'customer')
  const contact = part(order.customerSnapshot, 'contact')
  return {
    name: textOf(part(customer, 'companyProfile')?.legalName) ?? textOf(customer?.displayName),
    contact: textOf([contact?.preferredName ?? contact?.firstName, contact?.lastName].filter(Boolean).join(' ')),
    email: textOf(customer?.primaryEmail),
    address: ((order.billingAddressSnapshot ?? order.shippingAddressSnapshot) as AddressValue | null | undefined) ?? null,
  }
}

/** Amounts added to the order as a whole, with the same signs Open Mercato uses for the order total. */
export function chargesOf(adjustments: Array<Pick<SalesOrderAdjustment, 'kind' | 'scope' | 'label' | 'code' | 'amountNet' | 'amountGross'>>): Charge[] {
  return adjustments.flatMap(({ kind, scope, label, code, amountNet, amountGross }) => {
    const lowers = kind === 'discount' || kind === 'return'
    if (kind === 'tax' || (scope === 'line' && kind !== 'return')) return []
    const net = toDecimal(isZeroDecimal(amountNet) && kind === 'surcharge' ? amountGross : amountNet)
    const amount = lowers ? net.abs().neg() : kind === 'shipping' || kind === 'surcharge' ? net.abs() : net
    return amount.eq(0) ? [] : [{ kind, label: label ?? code ?? null, amount: decimalToString(amount) }]
  })
}

function linesOf(lines: SalesOrderLine[]) {
  return lines.map((line, index) => ({
    orderLineId: line.id,
    lineNumber: index + 1,
    kind: line.kind,
    name: line.name ?? undefined,
    sku: textOf(line.catalogSnapshot?.sku) ?? textOf(part(line.catalogSnapshot, 'variant')?.sku) ?? undefined,
    description: line.description ?? undefined,
    quantity: line.quantity,
    quantityUnit: line.quantityUnit ?? undefined,
    normalizedQuantity: line.normalizedQuantity,
    normalizedUnit: line.normalizedUnit ?? undefined,
    uomSnapshot: line.uomSnapshot ?? undefined,
    currencyCode: line.currencyCode,
    unitPriceNet: line.unitPriceNet,
    unitPriceGross: line.unitPriceGross,
    discountAmount: line.discountAmount,
    discountPercent: line.discountPercent,
    taxRate: line.taxRate,
    taxAmount: line.taxAmount,
    totalNetAmount: line.totalNetAmount,
    totalGrossAmount: line.totalGrossAmount,
  }))
}

/** Creates an invoice for everything on the order. The order must be one the signed-in user may see. */
export async function createInvoiceFromOrder(
  { orderId, organizationIds, tenantId }: { orderId: string; organizationIds: string[] | undefined; tenantId: string },
  ctx: CommandRuntimeContext,
  translate: Translate,
) {
  const services: Resolver = ctx.container
  const em = services.resolve<EntityManager>('em').fork()
  const order = await findOneWithDecryption(
    em,
    SalesOrder,
    { id: orderId, tenantId, deletedAt: null, ...(organizationIds ? { organizationId: { $in: organizationIds } } : {}) },
    {},
    { tenantId, organizationId: null },
  )
  if (!order) throw new CrudHttpError(404, { error: translate('invoicing.errors.orderNotFound', 'We could not find this order.') })
  const scope: Scope = { tenantId, organizationId: order.organizationId }

  return withOrderLock(services, `invoicing:${order.id}`, async () => {
    const refuse = (key: string, fallback: string, params?: Record<string, string>): never => {
      throw new CrudHttpError(422, { error: translate(key, fallback, params) })
    }
    if (order.status === 'canceled' || order.status === 'cancelled') {
      refuse('invoicing.errors.orderCanceled', 'This order is canceled, so it cannot be invoiced.')
    }
    const [active, lines, adjustments, settings] = await Promise.all([
      activeInvoiceNumber(services, order.id, tenantId),
      findWithDecryption(em, SalesOrderLine, { order: order.id, ...scope, deletedAt: null }, { orderBy: { lineNumber: 'asc' } }, scope),
      em.fork().find(SalesOrderAdjustment, { order: order.id, ...scope, deletedAt: null }, { orderBy: { position: 'asc' } }),
      readSettings(services, scope),
    ])
    if (active) refuse('invoicing.errors.alreadyInvoiced', 'This order already has an active invoice, {number}. Cancel it first to make a new one.', { number: active })

    const issueDate = new Date(new Date().toISOString().slice(0, 10))
    const input = {
      ...scope,
      orderId: order.id,
      issueDate,
      dueDate: new Date(issueDate.getTime() + settings.paymentTermsDays * DAY),
      currencyCode: order.currencyCode,
      lines: linesOf(lines),
      subtotalNetAmount: order.subtotalNetAmount,
      subtotalGrossAmount: order.subtotalGrossAmount,
      discountTotalAmount: order.discountTotalAmount,
      taxTotalAmount: order.taxTotalAmount,
      grandTotalNetAmount: order.grandTotalNetAmount,
      grandTotalGrossAmount: order.grandTotalGrossAmount,
      outstandingAmount: order.grandTotalGrossAmount,
      metadata: withDetails(null, {
        orderNumber: order.orderNumber,
        wholeOrder: true,
        charges: chargesOf(adjustments),
        ...(await seal(services, scope, { billTo: billToOf(order) })),
      }),
    }
    return ctx.container.resolve<CommandBus>('commandBus').execute<typeof input, { invoiceId: string }>('sales.invoices.create', {
      input,
      ctx: { ...ctx, selectedOrganizationId: order.organizationId },
    })
  })
}
