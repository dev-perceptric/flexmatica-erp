import type { EntityManager } from '@mikro-orm/postgresql'

type Resolver = { resolve: <T = unknown>(name: string) => T }

/**
 * Each lock keeps one database connection while the work uses another. The cap stops a burst of requests from
 * filling the connection pool with locks and leaving none for the work.
 */
const MAX_LOCKS_AT_ONCE = 4
let locksOpen = 0
const waiting: Array<() => void> = []

async function withFreeSlot<T>(work: () => Promise<T>): Promise<T> {
  if (locksOpen < MAX_LOCKS_AT_ONCE) locksOpen += 1
  else await new Promise<void>((next) => waiting.push(next))
  try {
    return await work()
  } finally {
    const next = waiting.shift()
    if (next) next()
    else locksOpen -= 1
  }
}

/**
 * Runs work with the same key one at a time, across all servers and workers.
 *
 * The lock has a transaction of its own that saves nothing. It is opened by hand on purpose: inside `transactional()`,
 * everything that uses the shared entity manager joins that transaction, so what the work saves would stay invisible
 * to the rest of the work until the lock is gone.
 */
export async function withOrderLock<T>(ctx: Resolver, key: string, work: () => Promise<T>): Promise<T> {
  return withFreeSlot(async () => {
    const lock = ctx.resolve<EntityManager>('em').fork()
    await lock.begin()
    try {
      // This connection only waits. A long receipt must not lose its lock because the database ends idle transactions.
      await lock.execute('set local idle_in_transaction_session_timeout = 0')
      await lock.execute('select pg_advisory_xact_lock(hashtextextended(?, 0))', [key])
      return await work()
    } finally {
      await lock.rollback()
    }
  })
}
