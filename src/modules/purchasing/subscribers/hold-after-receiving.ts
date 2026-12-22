import { reevaluateReservationsAfterStockIncrease } from '@open-mercato/core/modules/wms/lib/salesOrderInventoryAutomation'
import type { Resolver, Scope } from '../../../lib/commandScope'
import { unshippedOnly } from '../../stock_shipping/lib/unshipped'

// Confirmed sales orders that were waiting for these goods get them put on hold.
export const metadata = {
  event: 'purchasing.receipt.created',
  persistent: true,
  id: 'purchasing:hold-after-receiving',
}

export default async function handle(payload: Partial<Scope> & { variantIds?: string[] }, ctx: Resolver) {
  const { tenantId, organizationId, variantIds = [] } = payload
  if (!tenantId || !organizationId) return
  for (const catalogVariantId of variantIds) {
    await reevaluateReservationsAfterStockIncrease({ tenantId, organizationId, catalogVariantId }, unshippedOnly(ctx, { tenantId, organizationId }))
  }
}
