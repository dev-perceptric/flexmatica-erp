import type { Resolver, Scope } from '../lib/sales'
import { holdForWaitingOrders } from '../lib/sync'

// Goods from a purchase order and stock that someone typed in both come in this way. Open Mercato itself only looks
// at waiting orders when goods arrive on an advance shipping notice.
export const metadata = {
  event: 'wms.inventory.received',
  persistent: true,
  id: 'stock_shipping:hold-after-adding-stock',
}

export default async function handle(payload: Partial<Scope> & { catalogVariantId?: string | null }, ctx: Resolver) {
  const { tenantId, organizationId, catalogVariantId } = payload
  if (!tenantId || !organizationId || !catalogVariantId) return
  await holdForWaitingOrders(ctx, [catalogVariantId], { tenantId, organizationId })
}
