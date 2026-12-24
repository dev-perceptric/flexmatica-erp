import type { EntityManager } from '@mikro-orm/postgresql'
import type { Scope } from '../../../lib/commandScope'
import { baseCurrencyOf, currentRate } from '../../../lib/currency'
import type { Kit } from '../../../lib/documentCommands'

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

/** The currency and rate a new order or bill gets when the person did not choose any. */
export async function moneyFor(
  kit: Kit,
  input: { currencyCode?: string; exchangeRate?: string },
  usual: string | null | undefined,
): Promise<{ currencyCode: string; exchangeRate: string }> {
  const base = await baseCurrencyOf(kit.ctx, kit.scope)
  if (!base) return kit.refuse('purchasing.errors.noBaseCurrency', 'Set the base currency of your company first, in Settings under Currencies.')
  const currencyCode = input.currencyCode ?? usual ?? base
  if (currencyCode === base) return { currencyCode, exchangeRate: '1' }
  const exchangeRate = input.exchangeRate ?? (await currentRate(kit.ctx, kit.scope, currencyCode, base))
  return exchangeRate
    ? { currencyCode, exchangeRate }
    : kit.refuse('purchasing.errors.noRate', 'Enter the exchange rate from {currency} to {base}. There is no saved rate for today.', { currency: currencyCode, base })
}
