import { reevaluateReservationsAfterStockIncrease } from '@open-mercato/core/modules/wms/lib/salesOrderInventoryAutomation'
import type { Resolver, Scope } from '../lib/sales'
import { unshippedOnly } from '../lib/unshipped'

// Takes the place of wms:asn-line-received-reevaluate-reservations (switched off in src/modules.ts).
export const metadata = {
  event: 'wms.asn.line_received',
  persistent: true,
  id: 'stock_shipping:hold-after-receiving',
}

export default async function handle(payload: Partial<Scope> & { catalogVariantId?: string | null }, ctx: Resolver) {
  const { tenantId, organizationId } = payload
  if (!tenantId || !organizationId) return
  await reevaluateReservationsAfterStockIncrease(payload, unshippedOnly(ctx, { tenantId, organizationId }))
}
