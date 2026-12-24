import type { CommandBus } from '@open-mercato/shared/lib/commands'
import { LedgerAccount, LedgerAccountGroup, LedgerAccountType } from '@open-mercato/core/modules/ledger/data/entities'
import { baseCurrencyOf } from '../../../lib/currency'
import type { Work } from '../commands/action'
import { AccountingSettings } from '../data/entities'
import type { StartInput } from '../data/validators'
import { SECTIONS, type Role } from '../types'
import { accountTextKey, CHART, GROUPS, groupTextKey, JURISDICTION, LOST_TAX, typeTextKey } from './chart'
import { scheduleRefresh } from './queue'

/**
 * Turns accounting on: adds the accounts most companies need and saves from which day documents count. Running it again
 * after it stopped halfway goes on where it was.
 */
export async function startBooks({ startDay, yearStartMonth, claimsTax }: StartInput, { em, ctx, command, scope, userId, translate, refuse }: Work): Promise<string> {
  if (await em.findOne(AccountingSettings, scope)) refuse('accounting.errors.alreadyStarted', 'Accounting is already active for this company.', undefined, 409)
  if (!(await baseCurrencyOf(ctx, scope))) refuse('accounting.errors.noCurrency', 'Set the base currency of your company first, in Settings under Currencies.')

  const run = <Result>(id: string, input: Record<string, unknown>) =>
    ctx.resolve<CommandBus>('commandBus').execute<unknown, Result>(id, { input: { ...scope, ...input }, ctx: command, metadata: { skipLog: true } }).then(({ result }) => result)

  const groups = await em.find(LedgerAccountGroup, { ...scope, jurisdiction: JURISDICTION })
  for (const { section, name } of GROUPS) {
    if (groups.some((group) => group.code === SECTIONS[section])) continue
    const group = em.create(LedgerAccountGroup, { ...scope, jurisdiction: JURISDICTION, code: SECTIONS[section], name: translate(groupTextKey(section), name), createdAt: new Date() })
    em.persist(group)
    groups.push(group)
  }
  await em.flush()

  const [types, known] = await Promise.all([em.fork().find(LedgerAccountType, { ...scope, deletedAt: null }), em.fork().find(LedgerAccount, { ...scope, deletedAt: null })])
  const roles: Partial<Record<Role, string>> = {}
  for (const type of CHART) {
    const typeId = types.find((saved) => saved.number === type.number)?.id ?? (await run<{ ledgerAccountTypeId: string }>('ledger.createLedgerAccountType', {
      number: type.number,
      name: translate(typeTextKey(type.number), type.name),
      normalBalance: type.normal.toUpperCase(),
      accountGroupId: groups.find((group) => group.code === SECTIONS[type.section])?.id,
    })).ledgerAccountTypeId
    for (const account of type.accounts) {
      const id = known.find((saved) => saved.number === account.number)?.id ?? (await run<{ ledgerAccountId: string }>('ledger.createLedgerAccount', {
        number: account.number,
        accountTypeId: typeId,
        description: translate(accountTextKey(account.number), account.name),
      })).ledgerAccountId
      if (account.role) roles[account.role] = id
    }
  }

  const lostTax = !claimsTax && (await em.fork().findOne(LedgerAccount, { ...scope, number: LOST_TAX, deletedAt: null }))
  if (lostTax) roles.purchaseTax = lostTax.id

  const id = crypto.randomUUID()
  const now = new Date()
  em.persist(em.create(AccountingSettings, { id, ...scope, startDay, yearStartMonth, accounts: roles as Record<Role, string>, methodAccounts: {}, waiting: 0, createdBy: userId, createdAt: now, updatedAt: now }))
  await em.flush()
  await scheduleRefresh(ctx, scope)
  return id
}
