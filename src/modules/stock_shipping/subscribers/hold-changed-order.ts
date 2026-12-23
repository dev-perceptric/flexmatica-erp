import { reconcileInventoryForUpdatedOrder } from '@open-mercato/core/modules/wms_sales/lib/salesOrderInventoryAutomation'
import type { Resolver, Scope } from '../lib/sales'
import { restoreOrderHolds } from '../lib/sync'
import { unshippedOnly } from '../lib/unshipped'

// Takes the place of wms:sales-order-lines-reconcile-reservations (switched off in src/modules.ts).
export const metadata = {
  event: 'sales.document.totals.calculated',
  persistent: true,
  id: 'stock_shipping:hold-changed-order',
}

/** After the lines of an order change, it holds what it still has to send: no more, and no less. */
export default async function handle(payload: Partial<Scope> & { documentKind?: string | null; documentId?: string | null }, ctx: Resolver) {
  const { documentKind, documentId, tenantId, organizationId } = payload
  if (documentKind !== 'order' || !documentId || !tenantId || !organizationId) return
  const scope = { tenantId, organizationId }
  await reconcileInventoryForUpdatedOrder(payload, unshippedOnly(ctx, scope))
  await restoreOrderHolds(ctx, documentId, scope)
}
