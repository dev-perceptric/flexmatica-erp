import type { Resolver } from '../lib/sales'
import { releaseDeletedOrder } from '../lib/sync'

export const metadata = {
  event: 'sales.order.deleted',
  persistent: true,
  id: 'stock_shipping:release-deleted-order',
}

export default async function handle(payload: { orderId?: string | null; tenantId?: string | null }, ctx: Resolver) {
  if (payload.orderId && payload.tenantId) await releaseDeletedOrder(ctx, payload.orderId, payload.tenantId)
}
