import { reserveInventoryForConfirmedOrder } from '@open-mercato/core/modules/wms_sales/lib/salesOrderInventoryAutomation'
import type { Resolver, Scope } from '../lib/sales'
import { withOrderLock } from '../../../lib/orderLock'
import { restoreOrderHolds } from '../lib/sync'
import { unshippedOnly } from '../lib/unshipped'

// Takes the place of wms:sales-order-confirmed-reserve (switched off in src/modules.ts).
export const metadata = {
  event: 'sales.order.confirmed',
  persistent: true,
  id: 'stock_shipping:hold-confirmed-order',
}

export default async function handle(payload: Partial<Scope> & { orderId?: string | null }, ctx: Resolver) {
  const { orderId, tenantId, organizationId } = payload
  if (!orderId || !tenantId || !organizationId) return
  await withOrderLock(ctx, `stock_shipping:${orderId}`, () => reserveInventoryForConfirmedOrder(payload, unshippedOnly(ctx, { tenantId, organizationId })))
  // An order that is confirmed again can need as much as it already holds. Open Mercato takes that for a repeat.
  await restoreOrderHolds(ctx, orderId, { tenantId, organizationId })
}
