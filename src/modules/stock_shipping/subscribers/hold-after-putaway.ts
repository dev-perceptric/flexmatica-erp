import type { Resolver, Scope } from '../lib/sales'
import { holdForWaitingOrders } from '../lib/sync'

// Takes the place of wms:putaway-completed-reevaluate-reservations (switched off in src/modules.ts).
export const metadata = {
  event: 'wms.putaway.completed',
  persistent: true,
  id: 'stock_shipping:hold-after-putaway',
}

export default async function handle(payload: Partial<Scope> & { catalogVariantId?: string | null }, ctx: Resolver) {
  const { tenantId, organizationId, catalogVariantId } = payload
  if (!tenantId || !organizationId || !catalogVariantId) return
  await holdForWaitingOrders(ctx, [catalogVariantId], { tenantId, organizationId })
}
