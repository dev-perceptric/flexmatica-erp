import type { EntityManager } from '@mikro-orm/postgresql'
import type { Resolver, Scope } from '../../../lib/commandScope'
import type { Work } from '../commands/action'
import { AccountingPosting, AccountingSettings } from '../data/entities'
import type { SettingsInput } from '../data/validators'
import { ROLES, SECTIONS, type Role, type Settings } from '../types'
import { JURISDICTION, sectionsOf } from './chart'
import { readMonths } from './periods'

export async function readSettings(ctx: Resolver, scope: Scope): Promise<Settings | null> {
  const saved = await ctx.resolve<EntityManager>('em').fork().findOne(AccountingSettings, scope)
  return saved && {
    startDay: saved.startDay,
    yearStartMonth: saved.yearStartMonth,
    accounts: saved.accounts,
    methodAccounts: saved.methodAccounts,
    updatedAt: saved.updatedAt.toISOString(),
  }
}

/** The first day of the financial year that `day` is in. */
export function yearStart(day: string, yearStartMonth: number): string {
  const [year, month] = day.split('-').map(Number)
  return `${month >= yearStartMonth ? year : year - 1}-${String(yearStartMonth).padStart(2, '0')}-01`
}

const SETTLED: Role[] = ['receivable', 'payable', 'inventory', 'goodsReceived']

type Known = { id: string; name: string; section: string | null; type: string; currency: string | null }

export async function saveSettings({ em, scope, refuse }: Work, input: SettingsInput): Promise<string> {
  const saved = await em.findOne(AccountingSettings, scope)
  if (!saved) return refuse('accounting.errors.notStarted', 'Activate accounting first.')
  const accounts = await em.execute<Known[]>(
    `select a.id, coalesce(a.description, a.number) as name, g.code as section, t.number as type, a.currency_id as currency from ledger_accounts a join ledger_account_types t on t.id = a.account_type_id
     left join ledger_account_groups g on g.id = t.account_group_id and g.jurisdiction = '${JURISDICTION}' where a.tenant_id = ? and a.organization_id = ? and a.deleted_at is null`, [scope.tenantId, scope.organizationId])
  const check = (id: string, role: Role) => {
    const account = accounts.find((entry) => entry.id === id)
    if (!account) return refuse('accounting.errors.noAccount', 'One of these accounts no longer exists. Choose another one.')
    const fits = role === 'bank' ? account.type === '100' : sectionsOf(role).some((section) => SECTIONS[section] === account.section) && account.type !== '100' && !account.currency
    if (!fits) refuse('accounting.errors.wrongKind', '{account} can’t be used here. Choose an account of the same account type.', { account: account.name })
  }
  for (const role of ROLES) if (input.accounts[role]) check(input.accounts[role], role)
  for (const id of Object.values(input.methodAccounts)) check(id, 'bank')
  // What came in on these accounts is settled on them too, so half of it can't move to another one.
  for (const role of SETTLED) {
    if (!input.accounts[role] || input.accounts[role] === saved.accounts[role]) continue
    const [{ used }] = await em.execute<Array<{ used: boolean }>>('select exists (select 1 from journal_entry_lines where organization_id = ? and account_id = ?) as used', [scope.organizationId, saved.accounts[role]])
    if (used) refuse('accounting.errors.accountStays', '{account} already has postings, so it can’t be replaced. You can rename it in the chart of accounts.', { account: accounts.find((account) => account.id === saved.accounts[role])?.name ?? '' })
  }

  if (input.startDay !== saved.startDay) {
    if ((await readMonths(em.fork(), scope)).some((month) => month.locked)) refuse('accounting.errors.startLocked', 'Reopen your closed periods first. A new start date changes their balances.')
    // Every document is looked at again, because it can be in the books now or belong to the opening balances.
    await em.nativeUpdate(AccountingPosting, scope, { version: '' })
  }
  em.assign(saved, { startDay: input.startDay, yearStartMonth: input.yearStartMonth, accounts: { ...saved.accounts, ...input.accounts }, methodAccounts: input.methodAccounts, updatedAt: new Date() })
  await em.flush()
  return saved.id
}
