import type { EntityManager } from '@mikro-orm/postgresql'
import type { CommandBus } from '@open-mercato/shared/lib/commands'
import type { Resolver, Scope } from '../../../lib/commandScope'
import { systemContext } from './ledger'

export type Month = { id: string; from: string; to: string; locked: boolean }

const shift = (day: string, days: number): string => {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}
export const firstOfMonth = (day: string): string => `${day.slice(0, 7)}-01`
export function lastOfMonth(day: string): string {
  const [year, month] = day.split('-').map(Number)
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10)
}
export const dayBefore = (day: string): string => shift(day, -1)
export const nextDay = (day: string): string => shift(day, 1)

/** The month around `day`, without the days that belong to another period already. */
export function missingMonth(day: string, periods: Array<Pick<Month, 'from' | 'to'>>): { from: string; to: string } {
  const before = periods.filter((period) => period.to < day).map((period) => shift(period.to, 1))
  const after = periods.filter((period) => period.from > day).map((period) => shift(period.from, -1))
  return {
    from: [firstOfMonth(day), ...before].reduce((latest, value) => (value > latest ? value : latest)),
    to: [lastOfMonth(day), ...after].reduce((earliest, value) => (value < earliest ? value : earliest)),
  }
}

export async function readMonths(em: EntityManager, { tenantId, organizationId }: Scope): Promise<Month[]> {
  return em.execute<Month[]>(
    `select id, to_char(start_date, 'YYYY-MM-DD') as "from", to_char(end_date, 'YYYY-MM-DD') as "to", is_locked as locked from fiscal_periods
     where tenant_id = ? and organization_id = ? and deleted_at is null order by start_date`,
    [tenantId, organizationId],
  )
}

/** Finds days that can still take entries. Months appear by themselves when something happens in them. */
export class Calendar {
  private constructor(private readonly ctx: Resolver, private readonly scope: Scope, private months: Month[]) {}

  static async open(ctx: Resolver, scope: Scope): Promise<Calendar> {
    return new Calendar(ctx, scope, await readMonths(ctx.resolve<EntityManager>('em').fork(), scope))
  }

  async monthOf(day: string): Promise<Month> {
    const known = this.months.find((month) => month.from <= day && day <= month.to)
    if (known) return known
    const { from, to } = missingMonth(day, this.months)
    const { result } = await this.ctx.resolve<CommandBus>('commandBus').execute<unknown, { fiscalPeriodId: string }>('ledger.createFiscalPeriod', {
      input: { ...this.scope, startDate: from, endDate: to },
      ctx: systemContext(this.ctx, this.scope),
      metadata: { skipLog: true },
    })
    const month = { id: result.fiscalPeriodId, from, to, locked: false }
    this.months = [...this.months, month]
    return month
  }

  isLocked(day: string): boolean {
    return this.months.some((month) => month.locked && month.from <= day && day <= month.to)
  }

  /** This day, or the first one after it that is not locked. */
  async openDay(day: string): Promise<string> {
    const month = await this.monthOf(day)
    return month.locked ? this.openDay(shift(month.to, 1)) : day
  }
}
