import { reserveInventoryForConfirmedOrder } from '@open-mercato/core/modules/wms/lib/salesOrderInventoryAutomation'
import type { Resolver, Scope } from '../lib/sales'
import { withOrderLock } from '../lib/sync'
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
  await withOrderLock(ctx, orderId, () => reserveInventoryForConfirmedOrder(payload, unshippedOnly(ctx, { tenantId, organizationId })))
}
