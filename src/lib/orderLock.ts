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

/** Runs work with the same key one at a time, across all servers and workers. */
export async function withOrderLock<T>(ctx: Resolver, key: string, work: () => Promise<T>): Promise<T> {
  return withFreeSlot(() => ctx.resolve<EntityManager>('em').fork().transactional(async (lock) => {
    await lock.execute('select pg_advisory_xact_lock(hashtextextended(?, 0))', [key])
    return work()
  }))
}
