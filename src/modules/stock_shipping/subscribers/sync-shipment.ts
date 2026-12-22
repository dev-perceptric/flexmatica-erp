import type { Resolver } from '../lib/sales'
import { syncShipmentStock, type ShipmentRef } from '../lib/sync'

// Second chance: only sent when stock could not be updated while the shipment was being saved.
export const metadata = {
  event: 'stock_shipping.shipment.sync_requested',
  persistent: true,
  id: 'stock_shipping:sync-shipment',
}

export default async function handle(payload: ShipmentRef, ctx: Resolver) {
  await syncShipmentStock(payload, ctx)
}
