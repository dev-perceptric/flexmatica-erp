import type { EntityManager } from '@mikro-orm/postgresql'
import { ExchangeRate } from '@open-mercato/core/modules/currencies/data/entities'
import type { BaseCurrencyService } from '@open-mercato/core/modules/currencies/services/baseCurrencyService'
import { decimalToString, divideDecimals, roundDecimal } from '@open-mercato/shared/lib/decimal'
import type { Resolver, Scope } from '../../../lib/commandScope'
import type { Kit } from '../../../lib/documentCommands'
import type { Reach } from '../../../lib/http'

/** Purchasing changes of one company run one at a time, because stock, costs and numbers depend on their order. */
export const LOCK = 'purchasing'

const PREFIX = { order: 'PO', receipt: 'RCV', bill: 'BILL' } as const

/** The next free number. Two people saving at the same moment never get the same one. */
export async function nextNumber(em: EntityManager, { tenantId, organizationId }: Scope, kind: keyof typeof PREFIX): Promise<string> {
  const [row] = await em.execute<Array<{ value: number }>>(
    `insert into purchasing_counters (tenant_id, organization_id, kind, value) values (?, ?, ?, 1)
     on conflict (tenant_id, organization_id, kind) do update set value = purchasing_counters.value + 1 returning value`,
    [tenantId, organizationId, kind],
  )
  return `${PREFIX[kind]}-${String(row.value).padStart(5, '0')}`
}

export async function baseCurrencyOf(ctx: Resolver, scope: Scope): Promise<string | null> {
  const found = await ctx.resolve<BaseCurrencyService>('baseCurrencyService')
    .resolveBaseCurrency({ tenantId: scope.tenantId, organizationIds: [scope.organizationId] })
  return found.status === 'resolved' ? found.code : null
}

/** What one unit of `currency` is worth in the company's own currency, by the newest rate saved, or null without one. */
export async function currentRate(ctx: Resolver, scope: Scope, currency: string, base: string): Promise<string | null> {
  if (currency === base) return '1'
  const newest = (fromCurrencyCode: string, toCurrencyCode: string) =>
    ctx.resolve<EntityManager>('em').fork().findOne(
      ExchangeRate,
      { ...scope, fromCurrencyCode, toCurrencyCode, isActive: true, deletedAt: null, date: { $lte: new Date() } },
      { orderBy: { date: 'desc' } },
    )
  const [direct, reverse] = await Promise.all([newest(currency, base), newest(base, currency)])
  if (direct && (!reverse || direct.date >= reverse.date)) return decimalToString(direct.rate)
  return reverse ? decimalToString(roundDecimal(divideDecimals(1, reverse.rate), 8)) : null
}

/** The currency and rate a new order or bill gets when the person did not choose any. */
export async function moneyFor(
  kit: Kit,
  input: { currencyCode?: string; exchangeRate?: string },
  usual: string | null | undefined,
): Promise<{ currencyCode: string; exchangeRate: string }> {
  const base = await baseCurrencyOf(kit.ctx, kit.scope)
  if (!base) return kit.refuse('purchasing.errors.noBaseCurrency', 'Choose the main currency of your company first, in Settings under Currencies.')
  const currencyCode = input.currencyCode ?? usual ?? base
  if (currencyCode === base) return { currencyCode, exchangeRate: '1' }
  const exchangeRate = input.exchangeRate ?? (await currentRate(kit.ctx, kit.scope, currencyCode, base))
  return exchangeRate
    ? { currencyCode, exchangeRate }
    : kit.refuse('purchasing.errors.noRate', 'Type the exchange rate from {currency} to {base}. None is saved for today.', { currency: currencyCode, base })
}

export const iso = (value: Date | string | null | undefined): string | null => (value ? new Date(value).toISOString() : null)
export const today = (): string => new Date().toISOString().slice(0, 10)

export type Page<T> = { items: T[]; total: number; page: number; pageSize: number; totalPages: number }

/**
 * Runs a list query limited to the companies the user may see. `sql` needs the columns `tenant_id` and
 * `organization_id`, because the limit is applied here and nowhere else.
 */
export async function readPage<Row>(
  ctx: Resolver,
  reach: Reach,
  query: { from: string; params?: unknown[]; where?: Array<[string, ...unknown[]]>; orderBy: string; page: number; pageSize: number },
): Promise<Page<Row>> {
  const { page, pageSize } = query
  const empty = { items: [], total: 0, page, pageSize, totalPages: 1 }
  if (reach.organizationIds && !reach.organizationIds.length) return empty
  const where: Array<[string, ...unknown[]]> = [
    ['x.tenant_id = ?', reach.tenantId],
    ...(reach.organizationIds ? [[`x.organization_id in (${reach.organizationIds.map(() => '?').join(', ')})`, ...reach.organizationIds] as [string, ...unknown[]]] : []),
    ...(query.where ?? []),
  ]
  const conditions = where.map(([sql]) => sql).join(' and ')
  const params = [...(query.params ?? []), ...where.flatMap(([, ...values]) => values)]
  const em = ctx.resolve<EntityManager>('em').fork()
  const [{ count }] = await em.execute<Array<{ count: string }>>(`select count(*) from (${query.from}) x where ${conditions}`, params)
  const total = Number(count)
  const items = total
    ? await em.execute<Row[]>(`select x.* from (${query.from}) x where ${conditions} order by ${query.orderBy} limit ? offset ?`, [...params, pageSize, (page - 1) * pageSize])
    : []
  return { items, total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) }
}
