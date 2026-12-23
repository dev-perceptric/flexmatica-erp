import type { EntityManager } from '@mikro-orm/postgresql'
import { decimalToString, isZeroDecimal, negateDecimal, sumDecimals } from '@open-mercato/shared/lib/decimal'
import type { Resolver, Scope } from '../../../lib/commandScope'
import type { Translate } from '../../../lib/http'
import { minus, plus } from '../../../lib/amounts'
import type { AccountLedger, Section, Statement, StatementColumn, StatementRow } from '../types'
import { JURISDICTION } from './chart'
import { ENTRIES } from './entries'
import { kindOf, sectionOf } from './ledger'
import { dayBefore, lastOfMonth, nextDay } from './periods'
import { yearStart } from './settings'

export type Ask = { ctx: Resolver; scope: Scope; currency: string; yearStartMonth: number; translate: Translate }
type Period = { from?: string; to: string }
type AccountRow = { id: string; number: string; name: string; section: Section; typeName: string; typeNumber: string; values: string[] }

const sum = (values: string[]): string => decimalToString(sumDecimals(values))
const negate = (value: string): string => (isZeroDecimal(value) ? '0' : decimalToString(negateDecimal(value)))
const addUp = (rows: Array<{ values: string[] }>, columns: number): string[] => Array.from({ length: columns }, (_, index) => sum(rows.map((row) => row.values[index])))

/** What moved on every account in each period, as debit minus credit. Accounts where nothing ever happened stay out. */
async function movements({ ctx, scope }: Ask, periods: Period[]): Promise<AccountRow[]> {
  const columns = periods.map((_, index) => `coalesce(sum(l.debit - l.credit) filter (where (?::date is null or e.operation_date >= ?::date) and e.operation_date <= ?::date), 0)::text as v${index}`)
  const rows = await ctx.resolve<EntityManager>('em').fork().execute<Array<Record<string, string | null>>>(
    `select a.id, a.number, a.description as name, g.code as section, t.name as type_name, t.number as type_number, ${columns.join(', ')}
     from ledger_accounts a join ledger_account_types t on t.id = a.account_type_id
     left join ledger_account_groups g on g.id = t.account_group_id and g.jurisdiction = '${JURISDICTION}'
     join journal_entry_lines l on l.account_id = a.id join journal_entries e on e.id = l.journal_entry_id
     where a.tenant_id = ? and a.organization_id = ? group by a.id, g.id, t.id order by a.number`,
    [...periods.flatMap(({ from, to }) => [from ?? null, from ?? null, to]), scope.tenantId, scope.organizationId],
  )
  return rows.map((row) => ({
    id: row.id as string,
    number: row.number as string,
    name: row.name ?? (row.number as string),
    // An account made outside of Flexmatica can lack a kind. It still has to be somewhere, or nothing adds up.
    section: sectionOf(row.section) ?? 'asset',
    typeName: row.type_name as string,
    typeNumber: row.type_number as string,
    values: periods.map((_, index) => row[`v${index}`] ?? '0'),
  }))
}

const hasNumbers = ({ values }: { values: string[] }): boolean => values.some((value) => !isZeroDecimal(value))
const accountPage = (id: string, { from, to }: Period): string => `/backend/accounting/accounts/${id}?${new URLSearchParams({ ...(from ? { from } : {}), to })}`

/** One part of a statement: a heading, its accounts and their total. Income and debts turn around, so more is positive. */
function part(id: string, words: { title: string; total: string }, rows: AccountRow[], turn: boolean, periods: Period[], chosen: Period): { rows: StatementRow[]; totals: string[] } {
  const turned = rows.map((row) => ({ ...row, values: turn ? row.values.map(negate) : row.values }))
  const totals = addUp(turned, periods.length)
  const shown = turned.filter(hasNumbers)
  if (!shown.length) return { rows: [], totals }
  return {
    totals,
    rows: [
      { id, label: words.title, look: 'heading', values: [] },
      ...shown.map((row): StatementRow => ({ id: row.id, label: `${row.number} ${row.name}`, look: 'line', href: accountPage(row.id, chosen), values: row.values })),
      { id: `${id}Total`, label: words.total, look: 'total', values: totals },
    ],
  }
}

const shiftYear = (day: string, years: number): string => {
  const [year, month, date] = day.split('-').map(Number)
  const last = Number(lastOfMonth(`${year + years}-${String(month).padStart(2, '0')}-01`).slice(8))
  // The end of a month stays the end of the month, also in February.
  const isEnd = day === lastOfMonth(day)
  return `${year + years}-${String(month).padStart(2, '0')}-${String(isEnd ? last : Math.min(date, last)).padStart(2, '0')}`
}

export const COMPARISONS = ['none', 'before', 'year', 'months'] as const
export type Comparison = (typeof COMPARISONS)[number]

/** The periods next to each other in a profit and loss statement. The one people asked for comes first. */
export function periodsFor(from: string, to: string, compare: Comparison): Array<Required<Period>> {
  const chosen = { from, to }
  if (compare === 'year') return [chosen, { from: shiftYear(from, -1), to: shiftYear(to, -1) }]
  if (compare === 'before') {
    // Whole months are compared with the same number of months before.
    if (from.endsWith('-01') && to === lastOfMonth(to)) {
      const months = (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) + 1
      const start = new Date(Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1 - months, 1)).toISOString().slice(0, 10)
      return [chosen, { from: start, to: dayBefore(from) }]
    }
    const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)
    const end = dayBefore(from)
    return [chosen, { from: new Date(Date.parse(end) - days * 86_400_000).toISOString().slice(0, 10), to: end }]
  }
  if (compare === 'months') {
    const months: Array<Required<Period>> = []
    for (let day = from; day <= to && months.length < 24; day = nextDay(lastOfMonth(day))) months.push({ from: day, to: lastOfMonth(day) < to ? lastOfMonth(day) : to })
    return months.length > 1 ? [...months, chosen] : [chosen]
  }
  return [chosen]
}

export async function profitAndLoss(ask: Ask, { from, to, compare }: { from: string; to: string; compare: Comparison }): Promise<Statement> {
  const { translate } = ask
  const periods = periodsFor(from, to, compare)
  const rows = await movements(ask, periods)
  const of = (section: Section) => rows.filter((row) => row.section === section)
  const income = part('income', { title: translate('accounting.sections.income', 'Income'), total: translate('accounting.pl.incomeTotal', 'Total income') }, of('income'), true, periods, { from, to })
  const costs = part('costOfSales', { title: translate('accounting.sections.costOfSales', 'Cost of sales'), total: translate('accounting.pl.costTotal', 'Total cost of sales') }, of('costOfSales'), false, periods, { from, to })
  const expenses = part('expense', { title: translate('accounting.sections.expense', 'Expenses'), total: translate('accounting.pl.expenseTotal', 'Total expenses') }, of('expense'), false, periods, { from, to })
  const gross = income.totals.map((value, index) => minus(value, costs.totals[index]))
  const net = gross.map((value, index) => minus(value, expenses.totals[index]))
  const isEmpty = !income.rows.length && !costs.rows.length && !expenses.rows.length
  return {
    currency: ask.currency,
    columns: periods.map((period, index) => ({ label: compare === 'months' && index === periods.length - 1 && periods.length > 1 ? translate('accounting.pl.whole', 'Total') : '', ...period })),
    rows: isEmpty ? [] : [
      ...income.rows,
      ...costs.rows,
      { id: 'gross', label: translate('accounting.pl.gross', 'Gross profit'), look: 'result', values: gross },
      ...expenses.rows,
      { id: 'net', label: translate('accounting.pl.net', 'Profit'), look: 'result', values: net },
    ],
    notes: [],
  }
}

/** Profit since the books started, split at the start of the financial year. Nothing has to be closed by hand. */
export async function balanceSheet(ask: Ask, { day, compare }: { day: string; compare: boolean }): Promise<Statement> {
  const { translate, yearStartMonth } = ask
  const days = compare ? [day, shiftYear(day, -1)] : [day]
  const periods = days.map((to) => ({ to }))
  const [rows, years] = await Promise.all([movements(ask, periods), movements(ask, days.map((to) => ({ from: yearStart(to, yearStartMonth), to })))])
  const of = (section: Section) => rows.filter((row) => row.section === section)
  const profitOf = (list: AccountRow[]) => addUp(list.filter(({ section }) => section === 'income' || section === 'costOfSales' || section === 'expense'), days.length).map(negate)

  const assets = part('asset', { title: translate('accounting.sections.asset', 'What you own'), total: translate('accounting.bs.assetTotal', 'Total of what you own') }, of('asset'), false, periods, { to: day })
  const debts = part('liability', { title: translate('accounting.sections.liability', 'What you owe'), total: translate('accounting.bs.liabilityTotal', 'Total of what you owe') }, of('liability'), true, periods, { to: day })
  const equity = part('equity', { title: '', total: '' }, of('equity'), true, periods, { to: day })
  const thisYear = profitOf(years)
  const earlier = profitOf(rows).map((value, index) => minus(value, thisYear[index]))
  const equityTotal = equity.totals.map((value, index) => plus(plus(value, earlier[index]), thisYear[index]))
  const line = (id: string, label: string, values: string[]): StatementRow[] => (hasNumbers({ values }) ? [{ id, label, look: 'line', values }] : [])
  return {
    currency: ask.currency,
    columns: days.map((to) => ({ label: '', to })),
    rows: !rows.some(hasNumbers) ? [] : [
      ...assets.rows,
      ...debts.rows,
      { id: 'equity', label: translate('accounting.sections.equity', 'Owner’s share'), look: 'heading', values: [] },
      ...equity.rows.filter((row) => row.look === 'line'),
      ...line('earlier', translate('accounting.bs.earlier', 'Profit of earlier years'), earlier),
      ...line('thisYear', translate('accounting.bs.thisYear', 'Profit of this year'), thisYear),
      { id: 'equityTotal', label: translate('accounting.bs.equityTotal', 'Total owner’s share'), look: 'total', values: equityTotal },
      { id: 'balance', label: translate('accounting.bs.bothTotal', 'What you owe and owner’s share'), look: 'result', values: debts.totals.map((value, index) => plus(value, equityTotal[index])) },
    ],
    notes: [],
  }
}

export async function trialBalance(ask: Ask, { from, to }: { from: string; to: string }): Promise<Statement> {
  const { translate, ctx, scope } = ask
  const [balances, turnover] = await Promise.all([
    movements(ask, [{ to: dayBefore(from) }, { to }]),
    ctx.resolve<EntityManager>('em').fork().execute<Array<{ id: string; debit: string; credit: string }>>(
      `select l.account_id as id, sum(l.debit)::text as debit, sum(l.credit)::text as credit from journal_entry_lines l join journal_entries e on e.id = l.journal_entry_id
       where e.tenant_id = ? and e.organization_id = ? and e.operation_date between ?::date and ?::date group by 1`, [scope.tenantId, scope.organizationId, from, to]),
  ])
  const rows = balances.map((row): StatementRow & { values: string[] } => {
    const moved = turnover.find((entry) => entry.id === row.id)
    return { id: row.id, label: `${row.number} ${row.name}`, look: 'line', href: accountPage(row.id, { from, to }), values: [row.values[0], moved?.debit ?? '0', moved?.credit ?? '0', row.values[1]] }
  }).filter(hasNumbers)
  return {
    currency: ask.currency,
    columns: [
      { label: translate('accounting.tb.opening', 'Balance before') },
      { label: translate('accounting.fields.debit', 'Debit') },
      { label: translate('accounting.fields.credit', 'Credit') },
      { label: translate('accounting.tb.closing', 'Balance after') },
    ],
    rows: rows.length ? [...rows, { id: 'total', label: translate('accounting.fields.total', 'Total'), look: 'result', values: addUp(rows, 4) }] : [],
    notes: rows.length ? [{ text: translate('accounting.tb.note', 'Debit balances are positive and credit balances are negative. Both balance columns add up to zero when the books are right.') }] : [],
  }
}

type LineRow = { id: string; entry_id: string; number: string; day: string; source: string | null; document_number: string | null; description: string; debit: string; credit: string; running: string }

/** Every line on one account in a period, with the balance after each of them. */
export async function accountLedger({ ctx, scope, currency }: Ask, id: string, { from, to, page, pageSize }: { from: string; to: string; page: number; pageSize: number }): Promise<AccountLedger | null> {
  const em = ctx.resolve<EntityManager>('em').fork()
  const mine = [scope.tenantId, scope.organizationId]
  const [account] = await em.execute<Array<{ id: string; number: string; name: string | null; normal: string; currency: string | null }>>(
    `select a.id, a.number, a.description as name, lower(t.normal_balance) as normal, c.code as currency from ledger_accounts a join ledger_account_types t on t.id = a.account_type_id
     left join currencies c on c.id = a.currency_id where a.id = ? and a.tenant_id = ? and a.organization_id = ?`, [id, ...mine])
  if (!account) return null
  const isCredit = account.normal === 'credit'
  const [totals] = await em.fork().execute<Array<{ opening: string; closing: string; count: string }>>(
    `select coalesce(sum(l.debit - l.credit) filter (where e.operation_date < ?::date), 0)::text as opening, coalesce(sum(l.debit - l.credit), 0)::text as closing, count(*) filter (where e.operation_date >= ?::date) as count
     from journal_entry_lines l join journal_entries e on e.id = l.journal_entry_id where l.organization_id = ? and l.account_id = ? and e.operation_date <= ?::date`, [from, from, scope.organizationId, id, to])
  const rows = await em.fork().execute<LineRow[]>(
    `select * from (
       select l.id, x.id as entry_id, x.sequence_number as number, x.day, x.source_type as source, x.document_number, x.description, l.debit::text, l.credit::text,
         (sum(l.debit - l.credit) over (order by x.operation_date, x.sequence_number, l.id))::text as running, x.operation_date, x.sequence_number
       from (${ENTRIES}) x join journal_entry_lines l on l.journal_entry_id = x.id where l.organization_id = ? and l.account_id = ? and x.operation_date between ?::date and ?::date
     ) y order by operation_date, sequence_number, id limit ? offset ?`, [scope.organizationId, id, from, to, pageSize, (page - 1) * pageSize])
  const turn = (value: string) => (isCredit ? negate(value) : value)
  return {
    currency,
    account: { id: account.id, number: account.number, name: account.name ?? account.number, normal: isCredit ? 'credit' : 'debit', currency: account.currency },
    opening: turn(totals.opening),
    closing: turn(totals.closing),
    total: Number(totals.count),
    items: rows.map((row) => ({
      id: row.id,
      entryId: row.entry_id,
      entryNumber: Number(row.number),
      day: row.day,
      kind: kindOf(row.source),
      documentNumber: row.document_number,
      description: row.description,
      debit: row.debit,
      credit: row.credit,
      balance: turn(plus(totals.opening, row.running)),
    })),
  }
}

export const columnLabel = ({ label, from, to }: StatementColumn): string => label || [from, to].filter(Boolean).join(' – ')
