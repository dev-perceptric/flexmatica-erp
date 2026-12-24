import { createHash } from 'node:crypto'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { createModuleQueue, type Queue } from '@open-mercato/queue'
import type { Resolver, Scope } from '../../../lib/commandScope'

export const REFRESH_QUEUE = 'accounting-refresh'

type SchedulerService = { ensureModuleSchedule: (registration: Record<string, unknown>) => Promise<void> }

const logger = createLogger('accounting')
let queue: Queue<Scope> | null = null

/** Lets the background go on with documents that are still waiting. */
export async function requestRefresh({ tenantId, organizationId }: Scope): Promise<void> {
  queue ??= createModuleQueue<Scope>(REFRESH_QUEUE, { concurrency: 1 })
  await queue.enqueue({ tenantId, organizationId })
}

const idFor = (key: string): string => {
  const hex = createHash('sha256').update(key).digest('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`
}

/** The books are brought up to date whenever someone opens them. This keeps the work small when nobody does. */
export async function scheduleRefresh(ctx: Resolver, scope: Scope): Promise<void> {
  try {
    await ctx.resolve<SchedulerService>('schedulerService').ensureModuleSchedule({
      id: idFor(`accounting:refresh:${scope.organizationId}`),
      name: 'Post new documents to the general ledger',
      scopeType: 'organization',
      ...scope,
      scheduleType: 'interval',
      scheduleValue: '15m',
      targetType: 'queue',
      targetQueue: REFRESH_QUEUE,
      targetPayload: scope,
      sourceType: 'module',
      sourceModule: 'accounting',
      isEnabled: true,
    })
  } catch (error) {
    logger.warn('The books are only updated when someone opens them, because the schedule was not saved', { err: error })
  }
}
