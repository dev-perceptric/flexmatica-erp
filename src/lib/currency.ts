import type { EntityManager } from '@mikro-orm/postgresql'
import { ExchangeRate } from '@open-mercato/core/modules/currencies/data/entities'
import type { BaseCurrencyService } from '@open-mercato/core/modules/currencies/services/baseCurrencyService'
import { decimalToString, divideDecimals, roundDecimal } from '@open-mercato/shared/lib/decimal'
import type { Resolver, Scope } from './commandScope'

/** The company's own currency, or null when nobody chose one yet. */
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
