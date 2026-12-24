import type { EntityManager } from '@mikro-orm/postgresql'
import { absDecimal, compareDecimals, decimalToString, isZeroDecimal, negateDecimal } from '@open-mercato/shared/lib/decimal'
import { minus, plus } from '../../../lib/amounts'
import type { Resolver, Scope } from '../../../lib/commandScope'
import { today } from '../../../lib/lists'
import type { Check, Overview, PostingKind, Problem, Settings } from '../types'
import { pageOf } from './entries'
import { loadLedger, type Ledger } from './ledger'
import { dayBefore, firstOfMonth } from './periods'
import { yearStart } from './settings'
import { hasOpening, totalsOn } from './totals'

const PROBLEMS = 20

const negate = (value: string): string => (isZeroDecimal(value) ? '0' : decimalToString(negateDecimal(value)))

/** Small differences come from rounding average costs, so nobody has to look into those. */
const isClose = (difference: string, size: string): boolean =>
  compareDecimals(absDecimal(difference), 1) <= 0 || Number(difference) ** 2 <= (Number(size) * 0.001) ** 2

async function figuresOf(em: EntityManager, scope: Scope, settings: Settings): Promise<NonNullable<Overview['figures']>> {
  const now = today()
  const [row] = await em.execute<Array<Record<'cash' | 'owed' | 'owe' | 'month' | 'year', string>>>(
    `select coalesce(sum(l.debit - l.credit) filter (where t.number = '100'), 0)::text as cash,
       coalesce(sum(l.debit - l.credit) filter (where l.account_id = ?), 0)::text as owed,
       coalesce(sum(l.credit - l.debit) filter (where l.account_id = ?), 0)::text as owe,
       coalesce(sum(l.credit - l.debit) filter (where g.code in ('4', '5', '6') and e.operation_date >= ?::date), 0)::text as month,
       coalesce(sum(l.credit - l.debit) filter (where g.code in ('4', '5', '6') and e.operation_date >= ?::date), 0)::text as year
     from journal_entry_lines l join journal_entries e on e.id = l.journal_entry_id join ledger_accounts a on a.id = l.account_id
     join ledger_account_types t on t.id = a.account_type_id left join ledger_account_groups g on g.id = t.account_group_id and g.jurisdiction = 'GENERAL'
     where e.tenant_id = ? and e.organization_id = ? and e.operation_date <= ?::date`,
    [settings.accounts.receivable, settings.accounts.payable, firstOfMonth(now), yearStart(now, settings.yearStartMonth), scope.tenantId, scope.organizationId, now],
  )
  return { cash: row.cash, owedToYou: row.owed, youOwe: row.owe, profitThisMonth: row.month, profitThisYear: row.year }
}

/**
 * Compares the books with the documents. Amounts in other currencies move with the exchange rate, so only documents in
 * the company currency are compared, next to what the opening balances say about the others.
 */
async function checksOf(ctx: Resolver, scope: Scope, settings: Settings, ledger: Ledger): Promise<Check[]> {
  const em = ctx.resolve<EntityManager>('em').fork()
  const now = totalsOn(em, scope, ledger, today())
  const before = totalsOn(em, scope, ledger, dayBefore(settings.startDay))
  const [books, receivable, foreignReceivable, payable, foreignPayable, inventory] = await Promise.all([
    em.execute<Array<{ id: string; own: string; all: string }>>(
      `select l.account_id as id, sum(l.debit - l.credit) filter (where l.currency_id = ?)::text as own, sum(l.debit - l.credit)::text as all
       from journal_entry_lines l join journal_entries e on e.id = l.journal_entry_id where e.tenant_id = ? and e.organization_id = ? and e.operation_date <= ?::date and l.account_id in (?, ?, ?) group by 1`,
      [ledger.base.id, scope.tenantId, scope.organizationId, today(), settings.accounts.receivable, settings.accounts.payable, settings.accounts.inventory]),
    now.receivable('own'), before.receivable('foreign'), now.payable('own'), before.payable('foreign'), now.inventory(),
  ])
  const on = (id: string, which: 'own' | 'all') => books.find((row) => row.id === id)?.[which] ?? '0'
  const check = (id: Check['id'], inBooks: string, documents: string, href: string): Check => {
    const difference = minus(inBooks, documents)
    return { id, books: inBooks, documents, difference, ok: isClose(difference, documents), href }
  }
  return [
    check('receivable', on(settings.accounts.receivable, 'own'), plus(receivable.amount, foreignReceivable.amount), '/backend/reports/accounts-receivable'),
    check('payable', negate(on(settings.accounts.payable, 'own')), plus(payable.amount, foreignPayable.amount), '/backend/reports/accounts-payable'),
    check('inventory', on(settings.accounts.inventory, 'all'), inventory, '/backend/reports/stock-value'),
  ]
}

async function problemsOf(em: EntityManager, { tenantId, organizationId }: Scope): Promise<Overview['problems']> {
  const rows = await em.execute<Array<{ id: string; kind: PostingKind; source_id: string; group_id: string | null; number: string | null; day: string | null; problem: { code: string; values?: Record<string, string> } | null; total: string }>>(
    `select id, kind, source_id, group_id, number, to_char(day, 'YYYY-MM-DD') as day, problem, count(*) over () as total from accounting_postings
     where tenant_id = ? and organization_id = ? and status = 'problem' order by day, id limit ${PROBLEMS}`, [tenantId, organizationId])
  return {
    total: Number(rows[0]?.total ?? 0),
    items: rows.map((row): Problem => ({ id: row.id, kind: row.kind, number: row.number, day: row.day, code: row.problem?.code ?? 'failed', values: row.problem?.values ?? {}, href: pageOf(row.kind, row.source_id, row.group_id) })),
  }
}

export async function readOverview(ctx: Resolver, scope: Scope, settings: Settings | null, waiting: number): Promise<Overview> {
  const em = ctx.resolve<EntityManager>('em').fork()
  const ledger = await loadLedger(em.fork(), scope)
  const nothing: Overview = {
    started: Boolean(settings), currency: ledger?.base.code ?? null, settings, waiting, figures: null, problems: { total: 0, items: [] }, checks: [], bank: { open: 0 }, hasOpening: false, unsorted: { count: 0, accountId: null },
  }
  if (!settings || !ledger) return nothing
  const mine = [scope.tenantId, scope.organizationId]
  const [figures, checks, problems, opening, [counts]] = await Promise.all([
    figuresOf(em.fork(), scope, settings),
    // While documents are still waiting, the books are behind and a comparison says nothing.
    waiting ? [] : checksOf(ctx, scope, settings, ledger),
    problemsOf(em.fork(), scope),
    hasOpening(em.fork(), scope),
    em.fork().execute<Array<{ bank: number; unsorted: number }>>(
      `select (select count(*)::int from accounting_bank_lines where tenant_id = ? and organization_id = ? and status = 'open') as bank,
         (select count(distinct p.source_id)::int from accounting_postings p join journal_entry_lines l on l.journal_entry_id = p.entry_id and l.account_id = ? where p.tenant_id = ? and p.organization_id = ? and p.kind = 'bill') as unsorted`,
      [...mine, settings.accounts.expenses, ...mine]),
  ])
  return { ...nothing, figures, checks, problems, hasOpening: opening, bank: { open: counts.bank }, unsorted: { count: counts.unsorted, accountId: settings.accounts.expenses } }
}
