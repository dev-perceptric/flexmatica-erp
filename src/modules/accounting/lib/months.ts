import type { EntityManager } from '@mikro-orm/postgresql'
import type { CommandBus } from '@open-mercato/shared/lib/commands'
import type { Resolver, Scope } from '../../../lib/commandScope'
import { today } from '../../../lib/lists'
import type { Work } from '../commands/action'
import type { Period } from '../types'
import { Calendar, firstOfMonth, lastOfMonth, nextDay, readMonths, type Month } from './periods'
import { readSettings } from './settings'

/** Every month from the start of the books until now, so a month where nothing happened can be locked too. */
export async function fillMonths(ctx: Resolver, scope: Scope): Promise<Month[]> {
  const settings = await readSettings(ctx, scope)
  if (!settings) return []
  const calendar = await Calendar.open(ctx, scope)
  for (let day = settings.startDay; firstOfMonth(day) <= today(); day = nextDay(lastOfMonth(day))) await calendar.monthOf(day)
  return readMonths(ctx.resolve<EntityManager>('em').fork(), scope)
}

export async function listMonths(ctx: Resolver, { tenantId, organizationId }: Scope): Promise<Period[]> {
  return ctx.resolve<EntityManager>('em').fork().execute<Period[]>(
    `select p.id, to_char(p.start_date, 'YYYY-MM-DD') as "from", to_char(p.end_date, 'YYYY-MM-DD') as "to", p.is_locked as locked,
       (select count(*)::int from journal_entries e where e.tenant_id = p.tenant_id and e.organization_id = p.organization_id and e.operation_date between p.start_date and p.end_date) as entries
     from fiscal_periods p where p.tenant_id = ? and p.organization_id = ? and p.deleted_at is null order by p.start_date desc`,
    [tenantId, organizationId],
  )
}

async function setLock({ ctx, scope, command }: Work, months: Month[], locked: boolean): Promise<void> {
  for (const month of months.filter((entry) => entry.locked !== locked)) {
    await ctx.resolve<CommandBus>('commandBus').execute(locked ? 'ledger.lockFiscalPeriod' : 'ledger.unlockFiscalPeriod', { input: { ...scope, id: month.id }, ctx: command, metadata: { skipLog: true } })
  }
}

async function around(work: Work, id: string): Promise<{ months: Month[]; index: number }> {
  const months = await readMonths(work.em, work.scope)
  const index = months.findIndex((month) => month.id === id)
  if (index < 0) work.refuse('app.errors.notFound', 'This record no longer exists.', undefined, 404)
  return { months, index }
}

/** Locks a month and all months before it, so nothing can slip in further back. */
export async function lockUpTo(work: Work, id: string): Promise<string> {
  const { months, index } = await around(work, id)
  if (months[index].to >= today()) work.refuse('accounting.errors.monthNotOver', 'This period hasn’t ended yet. You can close it once it does.')
  await setLock(work, months.slice(0, index + 1), true)
  return id
}

/** Unlocks a month and all months after it. */
export async function unlockFrom(work: Work, id: string): Promise<string> {
  const { months, index } = await around(work, id)
  await setLock(work, months.slice(index), false)
  return id
}
