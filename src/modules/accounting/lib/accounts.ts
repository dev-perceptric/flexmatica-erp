import type { EntityManager } from '@mikro-orm/postgresql'
import type { CommandBus } from '@open-mercato/shared/lib/commands'
import { decimalToString, isZeroDecimal, toDecimal } from '@open-mercato/shared/lib/decimal'
import type { Resolver, Scope } from '../../../lib/commandScope'
import type { Work } from '../commands/action'
import type { AccountCreateInput, AccountUpdateInput } from '../data/validators'
import type { Account, AccountList, Role } from '../types'
import { JURISDICTION } from './chart'
import { loadLedger, sectionOf } from './ledger'
import { readSettings } from './settings'

type Row = {
  id: string; number: string; name: string | null; type_id: string; type_name: string; type_number: string; section: string | null; currency: string | null
  normal: string; balance: string; used: boolean; updated_at: Date
}

export async function listAccounts(ctx: Resolver, scope: Scope): Promise<AccountList | null> {
  const em = ctx.resolve<EntityManager>('em').fork()
  const mine = [scope.tenantId, scope.organizationId]
  const [ledger, settings] = await Promise.all([loadLedger(em.fork(), scope), readSettings(ctx, scope)])
  if (!ledger || !settings) return null
  const [rows, types] = await Promise.all([
    em.fork().execute<Row[]>(
      `select a.id, a.number, a.description as name, a.account_type_id as type_id, t.name as type_name, t.number as type_number, g.code as section, c.code as currency, lower(t.normal_balance) as normal,
         coalesce(sum(l.debit - l.credit), 0)::text as balance, count(l.id) > 0 as used, a.updated_at
       from ledger_accounts a join ledger_account_types t on t.id = a.account_type_id
       left join ledger_account_groups g on g.id = t.account_group_id and g.jurisdiction = '${JURISDICTION}'
       left join currencies c on c.id = a.currency_id
       left join journal_entry_lines l on l.organization_id = a.organization_id and l.account_id = a.id
       where a.tenant_id = ? and a.organization_id = ? and a.deleted_at is null group by a.id, t.id, g.id, c.id order by a.number`, mine),
    em.fork().execute<Array<{ id: string; number: string; name: string; section: string; normal: string }>>(
      `select t.id, t.number, t.name, g.code as section, lower(t.normal_balance) as normal from ledger_account_types t join ledger_account_groups g on g.id = t.account_group_id and g.jurisdiction = '${JURISDICTION}'
       where t.tenant_id = ? and t.organization_id = ? and t.deleted_at is null order by t.number`, mine),
  ])
  const sideOf = (value: string): 'debit' | 'credit' => (value === 'credit' ? 'credit' : 'debit')
  return {
    currency: ledger.base.code,
    roles: settings.accounts,
    items: rows.map((row): Account => ({
      id: row.id,
      number: row.number,
      name: row.name ?? row.number,
      typeId: row.type_id,
      typeName: row.type_name,
      typeNumber: row.type_number,
      section: sectionOf(row.section),
      currency: row.currency,
      normal: sideOf(row.normal),
      balance: sideOf(row.normal) === 'credit' && !isZeroDecimal(row.balance) ? decimalToString(toDecimal(row.balance).neg()) : row.balance,
      used: row.used,
      updatedAt: new Date(row.updated_at).toISOString(),
    })),
    types: types.flatMap((type) => {
      const section = sectionOf(type.section)
      return section ? [{ id: type.id, number: type.number, name: type.name, section, normal: sideOf(type.normal) }] : []
    }),
  }
}

/** The next free number of a kind, in steps of ten: 6100 when the kind 600 has 6000 to 6090. */
export function nextNumber(typeNumber: string, taken: string[], typeNumbers: string[]): string {
  const start = Number(typeNumber) * 10
  const end = Math.min(...typeNumbers.map((number) => Number(number) * 10).filter((number) => number > start), (Number(typeNumber[0]) + 1) * 1000)
  const used = new Set(taken)
  for (const step of [10, 1]) for (let number = start; number < end; number += step) if (!used.has(String(number))) return String(number)
  for (let number = start * 10; ; number += 1) if (!used.has(String(number))) return String(number)
}

export async function saveAccount(work: Work, input: AccountCreateInput | AccountUpdateInput): Promise<string> {
  const { ctx, scope, command, refuse } = work
  const list = await listAccounts(ctx, scope)
  if (!list) return refuse('accounting.errors.notStarted', 'Turn accounting on first.')
  const now = 'id' in input ? list.items.find((account) => account.id === input.id) : undefined
  if ('id' in input && !now) refuse('app.errors.notFound', 'This record no longer exists.', undefined, 404)
  const typeId = now?.typeId ?? (input as AccountCreateInput).typeId
  const type = list.types.find((entry) => entry.id === typeId)
  if (!now && !type) refuse('accounting.errors.noType', 'Choose what kind of account this is.')
  const number = input.number ?? nextNumber(type?.number ?? '1', list.items.map((account) => account.number), list.types.map((entry) => entry.number))
  // The first digit tells the kind of account, and the lists are in the order of the numbers.
  if (type && number[0] !== type.number[0]) refuse('accounting.errors.wrongNumber', 'The number of this kind of account starts with {start}.', { start: type.number[0] })

  const ledger = await loadLedger(work.em, scope)
  const code = input.currency && input.currency !== ledger?.base.code ? input.currency : null
  const currencyId = code ? ledger?.currencies.get(code) : null
  if (code && !currencyId) refuse('accounting.errors.unknownCurrency', 'Add {currency} to your currencies first.', { currency: code })
  if (code && type && type.number !== '100') refuse('accounting.errors.currencyOnlyBank', 'Only a bank or cash account can be kept in another currency.')

  const { result } = await ctx.resolve<CommandBus>('commandBus').execute<unknown, { ledgerAccountId: string }>(now ? 'ledger.updateLedgerAccount' : 'ledger.createLedgerAccount', {
    input: { ...scope, ...(now ? { id: now.id } : { accountTypeId: typeId }), number, description: input.name, currencyId },
    ctx: command,
    metadata: { skipLog: true },
  })
  return result.ledgerAccountId
}

export async function deleteAccount({ ctx, scope, command, refuse }: Work, id: string): Promise<string> {
  const settings = await readSettings(ctx, scope)
  const uses = settings ? [...(Object.keys(settings.accounts) as Role[]).map((role) => settings.accounts[role]), ...Object.values(settings.methodAccounts)] : []
  if (uses.includes(id)) refuse('accounting.errors.accountInUse', 'Automatic entries use this account. Choose another one for them in the accounting settings first.')
  await ctx.resolve<CommandBus>('commandBus').execute('ledger.deleteLedgerAccount', { input: { ...scope, id }, ctx: command, metadata: { skipLog: true } })
  return id
}
