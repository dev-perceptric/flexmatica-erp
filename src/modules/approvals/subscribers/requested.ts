import type { Resolver } from '../../../lib/commandScope'
import { notify, type RequestEvent } from '../lib/notify'

// Tells the people who can approve that someone is waiting for them.
export const metadata = { event: 'approvals.request.created', persistent: true, id: 'approvals:requested' }

export default function handle(payload: RequestEvent, ctx: Resolver) {
  return notify('requested', payload, ctx)
}
