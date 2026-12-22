import type { Resolver } from '../lib/sales'
import { releaseDeletedOrder } from '../lib/sync'

export const metadata = {
  event: 'stock_shipping.order.release_requested',
  persistent: true,
  id: 'stock_shipping:release-deleted-order',
}

export default async function handle(payload: { orderId: string; tenantId: string }, ctx: Resolver) {
  await releaseDeletedOrder(ctx, payload.orderId, payload.tenantId)
}
