import type { Resolver } from '../lib/details'
import { syncOrderInvoices, type OrderRef } from '../lib/sync'

// Second chance: only sent when balances could not be updated while the payment or invoice was being saved.
export const metadata = {
  event: 'invoicing.order.sync_requested',
  persistent: true,
  id: 'invoicing:sync-order-invoices',
}

export default async function handle(payload: OrderRef, ctx: Resolver) {
  await syncOrderInvoices(payload, ctx)
}
