import type { Resolver } from '../../../lib/commandScope'
import { notify, type RequestEvent } from '../lib/notify'

// Tells the person who asked that they can go ahead.
export const metadata = { event: 'approvals.request.approved', persistent: true, id: 'approvals:approved' }

export default function handle(payload: RequestEvent, ctx: Resolver) {
  return notify('approved', payload, ctx)
}
