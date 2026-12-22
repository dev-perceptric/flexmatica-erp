import type { Resolver } from '../../../lib/commandScope'
import { notify, type RequestEvent } from '../lib/notify'

// Tells the person who asked that the answer is no.
export const metadata = { event: 'approvals.request.declined', persistent: true, id: 'approvals:declined' }

export default function handle(payload: RequestEvent, ctx: Resolver) {
  return notify('declined', payload, ctx)
}
