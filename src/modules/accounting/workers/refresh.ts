import type { JobContext, QueuedJob, WorkerMeta } from '@open-mercato/queue'
import type { Resolver, Scope } from '../../../lib/commandScope'
import { refreshBooks } from '../lib/post'

export const metadata: WorkerMeta = { queue: 'accounting-refresh', id: 'accounting:refresh', concurrency: 1 }

export default async function handle(job: QueuedJob<Partial<Scope>>, ctx: JobContext & Resolver): Promise<void> {
  const { tenantId, organizationId } = job.payload
  if (tenantId && organizationId) await refreshBooks(ctx, { tenantId, organizationId }, { budget: 30_000, patient: true })
}
