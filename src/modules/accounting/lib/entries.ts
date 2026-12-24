import type { EntityManager } from '@mikro-orm/postgresql'
import { compareDecimals, decimalToString, divideDecimals, negateDecimal, roundDecimal } from '@open-mercato/shared/lib/decimal'
import type { z } from 'zod'
import type { Resolver, Scope } from '../../../lib/commandScope'
import type { Reach } from '../../../lib/http'
import { readPage } from '../../../lib/lists'
import { namesOf } from '../../../lib/people'
import type { Work } from '../commands/action'
import type { EntryInput, reverseSchema } from '../data/validators'
import type { EntryLine, EntryList, EntrySummary, EntryView, PostingKind } from '../types'
import { announceEntries, BANK_REFERENCE, kindOf, loadLedger, postEntry, referenceOf, reverseEntry, type LedgerLine } from './ledger'
import { releaseMatches } from './matches'
import { Calendar } from './periods'
import { readSettings } from './settings'

/** Where to see the document behind an entry. `groupId` is the order or bill it belongs to. */
export function pageOf(kind: PostingKind | null, sourceId: string | null, groupId: string | null): string | null {
  const at = (path: string, id: string | null) => (id ? `/backend/${path}/${id}` : null)
  switch (kind) {
    case 'invoice': return at('invoices', sourceId)
    case 'credit_note': return at('credit-notes', sourceId)
    case 'bill': case 'supplier_exchange': return at('supplier-bills', sourceId)
    case 'payment_out': return at('supplier-bills', groupId)
    case 'receipt': return at('purchase-orders', groupId)
    case 'purchase_difference': return at('purchase-orders', sourceId)
    case 'customer_exchange': return at('sales/orders', sourceId)
    case 'payment_in': case 'refund': case 'shipment': case 'return': return at('sales/orders', groupId)
    case 'stock': return '/backend/wms/inventory'
    case 'cost_change': return '/backend/product-costs'
    case null: return null
  }
}

type Row = {
  id: string; sequence_number: string; day: string; document_day: string | null; document_number: string | null; reference_type: string | null; reference_id: string | null
  description: string; type: EntrySummary['type']; amount: string; group_id: string | null; posted_at: Date; posted_by: string | null
  reversed_id: string | null; reversed_number: string | null; original_id: string | null; original_number: string | null; original_reference: string | null; original_source: string | null
}

/** A reversal shows the document of the entry it takes back. */
export const ENTRIES = `select e.id, e.tenant_id, e.organization_id, e.sequence_number, e.operation_date, to_char(e.operation_date, 'YYYY-MM-DD') as day, to_char(e.document_date, 'YYYY-MM-DD') as document_day,
    coalesce(e.document_number, o.document_number) as document_number, e.reference_type, e.reference_id, e.description, e.type, e.posted_at, e.posted_by,
    r.id as reversed_id, r.sequence_number as reversed_number, o.id as original_id, o.sequence_number as original_number, o.reference_type as original_reference, o.reference_id as original_source,
    case when o.id is null then e.reference_type else o.reference_type end as source_type
  from journal_entries e
  left join journal_entries o on e.type = 'REVERSAL' and e.reference_type = 'journal_entry' and o.id = e.reference_id
  left join journal_entries r on r.type = 'REVERSAL' and r.reference_type = 'journal_entry' and r.reference_id = e.id`
const WITH_AMOUNTS = `select x.*, (select sum(l.debit)::text from journal_entry_lines l where l.journal_entry_id = x.id) as amount,
    (select p.group_id from accounting_postings p where p.tenant_id = x.tenant_id and p.organization_id = x.organization_id and x.source_type = 'accounting.' || p.kind and p.source_id = coalesce(x.original_source, x.reference_id)) as group_id`

function summaryOf(row: Row): EntrySummary {
  const kind = kindOf(row.original_reference ?? row.reference_type)
  return {
    id: row.id,
    number: Number(row.sequence_number),
    day: row.day,
    documentDay: row.document_day,
    kind,
    documentNumber: row.document_number,
    description: row.description,
    type: row.type,
    amount: row.amount,
    href: pageOf(kind, row.original_source ?? row.reference_id, row.group_id),
    reversedBy: row.reversed_id ? { id: row.reversed_id, number: Number(row.reversed_number) } : null,
    reverses: row.original_id ? { id: row.original_id, number: Number(row.original_number) } : null,
  }
}

export type EntryFilter = { page: number; pageSize: number; search?: string; sortDir: 'asc' | 'desc'; sortField: 'number' | 'day'; kind?: PostingKind | 'manual'; from?: string; to?: string }

export async function listEntries(ctx: Resolver, scope: Scope, currency: string, { page, pageSize, search, sortDir, sortField, kind, from, to }: EntryFilter): Promise<EntryList> {
  const reach: Reach = { tenantId: scope.tenantId, organizationIds: [scope.organizationId] }
  const like = search ? `%${search.replace(/[\\%_]/g, '\\$&')}%` : null
  const where: Array<[string, ...unknown[]]> = [
    ...(like ? [['(x.description ilike ? or x.document_number ilike ? or x.sequence_number::text = ?)', like, like, search] as [string, ...unknown[]]] : []),
    ...(kind === 'manual' ? [[`(x.source_type is null or x.source_type = '${BANK_REFERENCE}')`] as [string]] : kind ? [['x.source_type = ?', referenceOf(kind)] as [string, string]] : []),
    ...(from ? [['x.operation_date >= ?::date', from] as [string, string]] : []),
    ...(to ? [['x.operation_date <= ?::date', to] as [string, string]] : []),
  ]
  const order = sortField === 'day' ? `x.operation_date ${sortDir}, x.sequence_number ${sortDir}` : `x.sequence_number ${sortDir}`
  const found = await readPage<Row>(ctx, reach, { from: ENTRIES, where, orderBy: order, page, pageSize })
  const extra = found.items.length
    ? await ctx.resolve<EntityManager>('em').fork().execute<Row[]>(`${WITH_AMOUNTS} from (${ENTRIES} where e.id in (${found.items.map(() => '?').join(', ')})) x`, found.items.map((row) => row.id))
    : []
  return { ...found, currency, items: found.items.map((row) => summaryOf(extra.find((full) => full.id === row.id) ?? row)) }
}

export async function readEntryView(ctx: Resolver, scope: Scope, id: string): Promise<EntryView | null> {
  const em = ctx.resolve<EntityManager>('em').fork()
  const [ledger, [row]] = await Promise.all([
    loadLedger(em.fork(), scope),
    em.fork().execute<Row[]>(`${WITH_AMOUNTS} from (${ENTRIES} where e.id = ? and e.tenant_id = ? and e.organization_id = ?) x`, [id, scope.tenantId, scope.organizationId]),
  ])
  if (!ledger || !row) return null
  const [lines, names] = await Promise.all([
    em.fork().execute<Array<{ id: string; account_id: string; number: string; name: string | null; debit: string; credit: string; currency_id: string; currency: string; rate: string; foreign: string }>>(
      `select l.id, l.account_id, a.number, a.description as name, l.debit::text, l.credit::text, l.currency_id, c.code as currency, l.exchange_rate::text as rate, l.amount_currency::text as "foreign"
       from journal_entry_lines l join ledger_accounts a on a.id = l.account_id join currencies c on c.id = l.currency_id where l.journal_entry_id = ? order by l.debit = 0, a.number`, [id]),
    namesOf(ctx, scope.tenantId, [row.posted_by]),
  ])
  const summary = summaryOf(row)
  return {
    currency: ledger.base.code,
    entry: {
      ...summary,
      postedAt: new Date(row.posted_at).toISOString(),
      postedBy: row.posted_by ? names.get(row.posted_by) ?? null : null,
      canReverse: canReverse(row),
      lines: lines.map((line): EntryLine => ({
        id: line.id,
        accountId: line.account_id,
        accountNumber: line.number,
        accountName: line.name ?? line.number,
        debit: line.debit,
        credit: line.credit,
        foreign: line.currency_id === ledger.base.id ? null : { currency: line.currency, amount: line.foreign, rate: line.rate },
      })),
    },
  }
}

/** Automatic entries follow their document, and entries from the bank page are taken back there. */
const canReverse = (row: Pick<Row, 'reference_type' | 'type' | 'reversed_id'>): boolean => !row.reference_type && row.type !== 'REVERSAL' && !row.reversed_id

async function dayOrRefuse({ ctx, scope, refuse }: Work, day: string): Promise<string> {
  const calendar = await Calendar.open(ctx, scope)
  if (calendar.isLocked(day)) refuse('accounting.errors.monthLocked', 'This accounting period is closed. Choose a date in an open period, or reopen the period first.')
  await calendar.monthOf(day)
  return day
}

export async function postManual(work: Work, input: EntryInput): Promise<string> {
  const { em, ctx, scope, command, refuse } = work
  const [ledger, settings] = await Promise.all([loadLedger(em, scope), readSettings(ctx, scope)])
  if (!ledger || !settings) return refuse('accounting.errors.notStarted', 'Activate accounting first.')
  if (input.day < settings.startDay) refuse('accounting.errors.beforeStart', 'Your accounting start date is {day}. Choose that date or a later one.', { day: settings.startDay })
  const lines = input.lines.map(({ accountId, debit, credit, foreign }): LedgerLine => {
    const account = ledger.accounts.get(accountId)
    if (!account) return refuse('accounting.errors.noAccount', 'One of these accounts no longer exists. Choose another one.')
    const amount = compareDecimals(debit, '0') > 0 ? debit : decimalToString(negateDecimal(credit))
    if (!account.currencyId || account.currencyId === ledger.base.id) return { accountId, amount }
    if (!foreign) return refuse('accounting.errors.foreignNeeded', '{account} is held in {currency}. Enter the amount in that currency as well.', { account: account.name, currency: account.currency ?? '' })
    const size = compareDecimals(debit, '0') > 0 ? debit : credit
    return { accountId, amount, foreign: { currencyId: account.currencyId, amount: foreign, rate: decimalToString(roundDecimal(divideDecimals(size, foreign), 8)) } }
  })
  const day = await dayOrRefuse(work, input.day)
  const type = input.opening ? 'OPENING' : 'NORMAL'
  const posted = await postEntry(command, scope, ledger.base.id, { day, number: input.number, description: input.description, type, lines }, { quiet: true })
  await announceEntries(scope, [{ ...posted, type, operationDate: day, referenceType: null, referenceId: null }])
  return posted.journalEntryId
}

export async function reverseManual(work: Work, { id, day, description }: z.infer<typeof reverseSchema>): Promise<string> {
  const { em, scope, command, refuse, translate } = work
  const [row] = await em.execute<Row[]>(`select x.* from (${ENTRIES} where e.id = ? and e.tenant_id = ? and e.organization_id = ?) x`, [id, scope.tenantId, scope.organizationId])
  if (!row) return refuse('app.errors.notFound', 'This record no longer exists.', undefined, 404)
  if (!canReverse(row)) refuse('accounting.errors.cantReverse', 'This entry can’t be reversed. It was posted from a source document, or it is already reversed.')
  if (day < row.day) refuse('accounting.errors.reverseEarlier', 'The reversal date can’t be before the posting date of the entry.')
  const openDay = await dayOrRefuse(work, day)
  const posted = await em.transactional(async (inner) => {
    await releaseMatches(inner, scope, id)
    return reverseEntry({ ...command, transactionalEm: inner }, scope, id, openDay, description ?? translate('accounting.entries.reversalOf', 'Reversal of journal entry {number}', { number: row.sequence_number }), { quiet: true })
  })
  await announceEntries(scope, [{ ...posted, type: 'REVERSAL', operationDate: openDay, referenceType: 'journal_entry', referenceId: id }])
  return posted.journalEntryId
}
