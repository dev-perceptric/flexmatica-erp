import type { EntityManager } from '@mikro-orm/postgresql'
import type { Scope } from '../../../lib/commandScope'
import { AccountingBankLine, AccountingBankMatch } from '../data/entities'

/** Once an entry is taken back, the bank line it was matched with waits for a new match. */
export async function releaseMatches(em: EntityManager, scope: Scope, entryId: string): Promise<void> {
  const rows = await em.execute<Array<{ id: string; bank_line_id: string }>>(
    `select m.id, m.bank_line_id from accounting_bank_matches m join journal_entry_lines l on l.id = m.entry_line_id where l.journal_entry_id = ? and m.tenant_id = ? and m.organization_id = ?`,
    [entryId, scope.tenantId, scope.organizationId],
  )
  if (!rows.length) return
  const lines = [...new Set(rows.map((row) => row.bank_line_id))]
  // A bank line that paid for several entries no longer adds up, so all of its matches go.
  await em.nativeDelete(AccountingBankMatch, { ...scope, bankLineId: { $in: lines } })
  await em.nativeUpdate(AccountingBankLine, { ...scope, id: { $in: lines } }, { status: 'open', updatedAt: new Date() })
}

/** Matches bank lines with the one journal line that has the same amount, when there is no doubt which one it is. */
export async function matchByAmount(em: EntityManager, scope: Scope): Promise<number> {
  const pairs = await em.execute<Array<{ bank_line_id: string; entry_line_id: string }>>(
    `with open_bank as (select b.id, b.account_id, b.day, b.amount from accounting_bank_lines b where b.tenant_id = ? and b.organization_id = ? and b.status = 'open'),
     pairs as (
       select b.id as bank_line_id, l.id as entry_line_id, count(*) over (partition by b.id) as of_bank, count(*) over (partition by l.id) as of_entry
       from open_bank b
       join journal_entry_lines l on l.organization_id = ? and l.account_id = b.account_id
       join journal_entries e on e.id = l.journal_entry_id and e.type not in ('REVERSAL', 'OPENING')
       join ledger_accounts a on a.id = l.account_id
       where (case when a.currency_id is null then l.debit - l.credit when l.debit > 0 then l.amount_currency else -l.amount_currency end) = b.amount
         and e.operation_date between b.day - 5 and b.day + 5
         and not exists (select 1 from accounting_bank_matches m where m.entry_line_id = l.id)
         and not exists (select 1 from journal_entries r where r.type = 'REVERSAL' and r.reference_type = 'journal_entry' and r.reference_id = e.id)
     ) select bank_line_id, entry_line_id from pairs where of_bank = 1 and of_entry = 1`,
    [scope.tenantId, scope.organizationId, scope.organizationId],
  )
  if (!pairs.length) return 0
  await em.transactional(async (inner) => {
    for (const pair of pairs) inner.persist(inner.create(AccountingBankMatch, { ...scope, bankLineId: pair.bank_line_id, entryLineId: pair.entry_line_id, createdBy: null, createdAt: new Date() }))
    await inner.nativeUpdate(AccountingBankLine, { ...scope, id: { $in: pairs.map((pair) => pair.bank_line_id) } }, { status: 'matched', updatedAt: new Date() })
  })
  return pairs.length
}
