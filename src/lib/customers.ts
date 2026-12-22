import type { EntityManager } from '@mikro-orm/postgresql'
import { SalesOrder } from '@open-mercato/core/modules/sales/data/entities'
import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import type { Resolver } from './commandScope'

type Snapshot = Record<string, unknown> | null | undefined
export const textOf = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null)
export const partOf = (value: Snapshot, key: string): Snapshot => (value?.[key] as Snapshot) ?? null

/** The name on a sales order, as it was when the order was made. */
export function customerNameOf(snapshot: Snapshot): string | null {
  const customer = partOf(snapshot, 'customer')
  return textOf(partOf(customer, 'companyProfile')?.legalName) ?? textOf(customer?.displayName)
}

/** Customer names of sales orders by order id. They are encrypted, so SQL can't read them. */
export async function customersOfOrders(ctx: Resolver, tenantId: string, orderIds: string[]): Promise<Map<string, string | null>> {
  const ids = [...new Set(orderIds)]
  if (!ids.length) return new Map()
  const orders = await findWithDecryption(ctx.resolve<EntityManager>('em').fork(), SalesOrder, { id: { $in: ids }, tenantId }, {}, { tenantId, organizationId: null })
  return new Map(orders.map((order) => [order.id, customerNameOf(order.customerSnapshot)]))
}
