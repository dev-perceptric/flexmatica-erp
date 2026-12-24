import { createHash } from 'node:crypto'
import type { EntityManager } from '@mikro-orm/postgresql'
import { compareDecimals, decimalToString, isZeroDecimal, multiplyDecimals, negateDecimal, roundDecimal, sumDecimals } from '@open-mercato/shared/lib/decimal'
import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import type { Resolver, Scope } from '../../../lib/commandScope'
import { minus, plus } from '../../../lib/amounts'
import type { Work } from '../commands/action'
import { AccountingBankLine, AccountingBankMatch } from '../data/entities'
import type { BankLineInput, ImportInput } from '../data/validators'
import type { BankAccount, BankCandidate, BankLine, BankLineList, BankLineStatus } from '../types'
import { rateOn } from './drafts'
import { ENTRIES } from './entries'
import { announceEntries, BANK_REFERENCE, kindOf, loadLedger, postEntry, reverseEntry, type Ledger, type LedgerLine, type News } from './ledger'
import { matchByAmount } from './matches'
import { Calendar } from './periods'
import { readSettings } from './settings'

const BANK_TYPE = '100'
const SUGGESTIONS = 5

/** What a journal line did to the bank account, in the currency the account is kept in. */
const MOVED = `(case when a.currency_id is null then l.debit - l.credit when l.debit > 0 then l.amount_currency else -l.amount_currency end)`
/** Journal lines a bank line can still belong to. Opening balances are in the bank already. */
const FREE = `from (${ENTRIES}) x join journal_entry_lines l on l.journal_entry_id = x.id join ledger_accounts a on a.id = l.account_id
  where x.type not in ('REVERSAL', 'OPENING') and x.reversed_id is null and not exists (select 1 from accounting_bank_matches m where m.entry_line_id = l.id)`

export async function listBankAccounts(ctx: Resolver, { tenantId, organizationId }: Scope, currency: string): Promise<BankAccount[]> {
  const rows = await ctx.resolve<EntityManager>('em').fork().execute<Array<{ id: string; number: string; name: string | null; currency: string | null; balance: string; open: number; last_day: string | null }>>(
    `select a.id, a.number, a.description as name, c.code as currency, coalesce((select sum(${MOVED}) from journal_entry_lines l where l.organization_id = a.organization_id and l.account_id = a.id), 0)::text as balance,
       (select count(*)::int from accounting_bank_lines b where b.account_id = a.id and b.status = 'open') as open, (select to_char(max(b.day), 'YYYY-MM-DD') from accounting_bank_lines b where b.account_id = a.id) as last_day
     from ledger_accounts a join ledger_account_types t on t.id = a.account_type_id and t.number = '${BANK_TYPE}' left join currencies c on c.id = a.currency_id
     where a.tenant_id = ? and a.organization_id = ? and a.deleted_at is null order by a.number`, [tenantId, organizationId])
  return rows.map((row) => ({ id: row.id, number: row.number, name: row.name ?? row.number, currency: row.currency ?? currency, balance: row.balance, open: row.open, lastDay: row.last_day }))
}

type CandidateRow = { id: string; entry_id: string; number: string; day: string; source: string | null; document_number: string | null; description: string; amount: string; bank_line_id: string }
const CANDIDATE = `l.id, x.id as entry_id, x.sequence_number as number, x.day, x.source_type as source, x.document_number, x.description, ${MOVED}::text as amount`
const candidateOf = (row: CandidateRow): BankCandidate => ({
  id: row.id, entryId: row.entry_id, entryNumber: Number(row.number), day: row.day, kind: kindOf(row.source), documentNumber: row.document_number, description: row.description, amount: row.amount,
})

export type BankFilter = { accountId: string; status: BankLineStatus; page: number; pageSize: number }

export async function listBankLines(ctx: Resolver, scope: Scope, account: BankAccount, { accountId, status, page, pageSize }: BankFilter): Promise<BankLineList> {
  const em = ctx.resolve<EntityManager>('em').fork()
  const where = { ...scope, accountId, status }
  const [total, lines, [totals]] = await Promise.all([
    em.fork().count(AccountingBankLine, where),
    findWithDecryption(em.fork(), AccountingBankLine, where, { orderBy: { day: 'desc', createdAt: 'desc', id: 'asc' }, limit: pageSize, offset: (page - 1) * pageSize }, scope),
    em.fork().execute<Array<{ not_in_bank: string; not_in_books: string }>>(
      `select coalesce((select sum(${MOVED}) from journal_entry_lines l join journal_entries e on e.id = l.journal_entry_id join ledger_accounts a on a.id = l.account_id
           where l.organization_id = ? and l.account_id = ? and e.type <> 'OPENING' and not exists (select 1 from accounting_bank_matches m where m.entry_line_id = l.id)
             and not (e.type = 'REVERSAL' and exists (select 1 from journal_entries o where o.id = e.reference_id and o.type = 'OPENING'))), 0)::text as not_in_bank,
         coalesce((select sum(b.amount) from accounting_bank_lines b where b.account_id = ? and b.status = 'open'), 0)::text as not_in_books`, [scope.organizationId, accountId, accountId]),
  ])
  const ids = lines.map((line) => line.id)
  const marks = ids.map(() => '?').join(', ')
  const [matched, suggested] = ids.length ? await Promise.all([
    em.fork().execute<CandidateRow[]>(
      `select ${CANDIDATE}, m.bank_line_id from accounting_bank_matches m join journal_entry_lines l on l.id = m.entry_line_id join (${ENTRIES}) x on x.id = l.journal_entry_id join ledger_accounts a on a.id = l.account_id
       where m.bank_line_id in (${marks}) order by x.day, x.sequence_number`, ids),
    status !== 'open' ? [] : em.fork().execute<CandidateRow[]>(
      `select * from (select ${CANDIDATE}, b.id as bank_line_id, row_number() over (partition by b.id order by abs(x.operation_date - b.day), x.sequence_number) as place
         from accounting_bank_lines b join lateral (select * from (select l.*, x.operation_date as entry_day ${FREE} and l.organization_id = b.organization_id and l.account_id = b.account_id and ${MOVED} = b.amount) f) l on true
         join (${ENTRIES}) x on x.id = l.journal_entry_id join ledger_accounts a on a.id = l.account_id where b.id in (${marks})) s where place <= ${SUGGESTIONS} order by place`, ids),
  ]) : [[], []]
  return {
    total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)),
    currency: account.currency,
    summary: { books: account.balance, notInBank: totals.not_in_bank, notInBooks: totals.not_in_books, bank: plus(minus(account.balance, totals.not_in_bank), totals.not_in_books) },
    items: lines.map((line): BankLine => ({
      id: line.id,
      day: line.day,
      amount: line.amount,
      description: line.description,
      status: line.status,
      recorded: Boolean(line.entryId),
      matches: matched.filter((row) => row.bank_line_id === line.id).map(candidateOf),
      suggestions: suggested.filter((row) => row.bank_line_id === line.id).map(candidateOf),
    })),
  }
}

/** Journal lines someone can pick by hand, for example when one transfer paid for several invoices. */
export async function listCandidates(ctx: Resolver, scope: Scope, bankLineId: string, search: string | undefined): Promise<BankCandidate[]> {
  const like = search ? `%${search.replace(/[\\%_]/g, '\\$&')}%` : null
  const rows = await ctx.resolve<EntityManager>('em').fork().execute<CandidateRow[]>(
    `select ${CANDIDATE}, b.id as bank_line_id from accounting_bank_lines b join lateral (select l.id ${FREE} and l.organization_id = b.organization_id and l.account_id = b.account_id) f on true
     join journal_entry_lines l on l.id = f.id join (${ENTRIES}) x on x.id = l.journal_entry_id join ledger_accounts a on a.id = l.account_id
     where b.id = ? and b.tenant_id = ? and b.organization_id = ? and sign(${MOVED}) = sign(b.amount)${like ? ' and (x.document_number ilike ? or x.description ilike ?)' : ''} order by abs(x.operation_date - b.day), x.sequence_number limit 100`,
    [bankLineId, scope.tenantId, scope.organizationId, ...(like ? [like, like] : [])])
  return rows.map(candidateOf)
}

const isBank = (ledger: Ledger, accountId: string): boolean => ledger.accounts.get(accountId)?.typeNumber === BANK_TYPE

/** Adds the lines of a bank file. Lines that came in before are skipped, and so are days before the books start. */
export async function importLines({ em, ctx, scope, userId, refuse }: Work, { accountId, lines }: ImportInput): Promise<string> {
  const [ledger, settings] = await Promise.all([loadLedger(em, scope), readSettings(ctx, scope)])
  if (!ledger || !settings) return refuse('accounting.errors.notStarted', 'Activate accounting first.')
  if (!isBank(ledger, accountId)) refuse('accounting.errors.noAccount', 'One of these accounts no longer exists. Choose another one.')
  const seen = new Map<string, number>()
  const rows = lines.filter((line) => line.day >= settings.startDay).map((line) => {
    // Two equal lines on one day are two payments, so the second one gets a fingerprint of its own.
    const key = [line.day, decimalToString(line.amount), line.reference || line.description].join('|')
    const place = (seen.get(key) ?? 0) + 1
    seen.set(key, place)
    return { ...line, fingerprint: createHash('sha256').update(`${key}|${place}`).digest('hex') }
  })
  if (!rows.length) refuse('accounting.errors.fileTooOld', 'All transactions in this file are dated before {day}, your accounting start date.', { day: settings.startDay })
  const known = new Set((await em.find(AccountingBankLine, { ...scope, accountId, fingerprint: { $in: rows.map((row) => row.fingerprint) } }, { fields: ['fingerprint'] })).map((row) => row.fingerprint))
  const now = new Date()
  const saving = em.fork()
  for (const row of rows) {
    if (known.has(row.fingerprint)) continue
    saving.persist(saving.create(AccountingBankLine, {
      ...scope, accountId, day: row.day, amount: row.amount, description: row.description || row.reference || '—', fingerprint: row.fingerprint, status: 'open', createdBy: userId, createdAt: now, updatedAt: now,
    }))
  }
  await saving.flush()
  await matchByAmount(em.fork(), scope)
  return accountId
}

/** Takes out the lines nobody worked on, for example after someone chose the wrong file. */
export async function clearLines({ em, scope }: Work, accountId: string): Promise<string> {
  await em.nativeDelete(AccountingBankLine, { ...scope, accountId, status: 'open' })
  return accountId
}

export async function changeLine(work: Work, input: BankLineInput): Promise<string> {
  const { em, scope, userId, refuse, command, ctx, translate } = work
  const [line] = await findWithDecryption(em, AccountingBankLine, { ...scope, id: input.id }, {}, scope)
  if (!line) return refuse('app.errors.notFound', 'This record no longer exists.', undefined, 404)
  if ((input.action === 'reopen') === (line.status === 'open')) refuse('accounting.errors.lineChanged', 'This transaction was changed by another user. Reload the page.', undefined, 409)
  const now = new Date()

  if (input.action === 'ignore') {
    await em.nativeUpdate(AccountingBankLine, { id: line.id, ...scope }, { status: 'ignored', updatedAt: now })
    return line.id
  }

  if (input.action === 'reopen') {
    // The entry can be on a later day than the bank line, when the month of the line was locked.
    const [entry] = line.entryId ? await em.execute<Array<{ day: string }>>(`select to_char(operation_date, 'YYYY-MM-DD') as day from journal_entries where id = ? and organization_id = ?`, [line.entryId, scope.organizationId]) : []
    const day = entry ? await (await Calendar.open(ctx, scope)).openDay(entry.day) : null
    const news: News[] = []
    await em.transactional(async (inner) => {
      await inner.nativeDelete(AccountingBankMatch, { ...scope, bankLineId: line.id })
      await inner.nativeUpdate(AccountingBankLine, { id: line.id, ...scope }, { status: 'open', entryId: null, updatedAt: now })
      if (line.entryId && day) {
        const taken = await reverseEntry({ ...command, transactionalEm: inner }, scope, line.entryId, day, translate('accounting.bank.takenBack', 'Bank transaction reversed'), { quiet: true })
        news.push({ ...taken, type: 'REVERSAL', operationDate: day, referenceType: 'journal_entry', referenceId: line.entryId })
      }
    })
    await announceEntries(scope, news)
    return line.id
  }

  const match = async (inner: EntityManager, entryLineIds: string[], entryId: string | null) => {
    for (const entryLineId of entryLineIds) inner.persist(inner.create(AccountingBankMatch, { ...scope, bankLineId: line.id, entryLineId, createdBy: userId, createdAt: now }))
    await inner.flush()
    await inner.nativeUpdate(AccountingBankLine, { id: line.id, ...scope }, { status: 'matched', entryId, updatedAt: now })
  }

  if (input.action === 'match') {
    const ids = [...new Set(input.entryLineIds)]
    const found = await em.execute<Array<{ id: string; amount: string }>>(
      `select l.id, ${MOVED}::text as amount ${FREE} and x.tenant_id = ? and x.organization_id = ? and l.account_id = ? and l.id in (${ids.map(() => '?').join(', ')})`, [scope.tenantId, scope.organizationId, line.accountId, ...ids])
    if (found.length !== ids.length) refuse('accounting.errors.lineChanged', 'This transaction was changed by another user. Reload the page.', undefined, 409)
    if (compareDecimals(sumDecimals(found.map((row) => row.amount)), line.amount) !== 0) refuse('accounting.errors.matchAmount', 'The selected entries don’t equal the amount of the bank transaction.')
    await em.transactional((inner) => match(inner, ids, null))
    return line.id
  }

  const ledger = await loadLedger(em, scope)
  const bank = ledger?.accounts.get(line.accountId)
  const other = ledger?.accounts.get(input.accountId)
  if (!ledger || !bank || !other || bank.id === other.id) return refuse('accounting.errors.noAccount', 'One of these accounts no longer exists. Choose another one.')
  const isForeign = Boolean(bank.currency) && bank.currency !== ledger.base.code
  if (other.currency && other.currency !== (bank.currency ?? ledger.base.code)) refuse('accounting.errors.otherCurrency', '{account} is held in {currency}. Post this as a journal entry, so you can enter both amounts.', { account: other.name, currency: other.currency })
  const rate = isForeign ? await rateOn({ em, scope, ledger }, bank.currency as string, line.day) : '1'
  if (!rate) return refuse('accounting.errors.noRate', 'Add an exchange rate for {currency} first, in Settings under Exchange rates.', { currency: bank.currency as string })
  const amount = decimalToString(roundDecimal(multiplyDecimals(line.amount, rate), ledger.base.places))
  if (isZeroDecimal(amount)) refuse('accounting.errors.tooSmall', 'This amount is too small to post.')
  const foreign = (value: string) => (isForeign ? { foreign: { currencyId: bank.currencyId as string, amount: value, rate } } : {})
  const opposite = (value: string) => decimalToString(negateDecimal(value))
  const lines: LedgerLine[] = [{ accountId: bank.id, amount, ...foreign(line.amount) }, { accountId: other.id, amount: opposite(amount), ...foreign(opposite(line.amount)) }]

  const calendar = await Calendar.open(ctx, scope)
  const day = await calendar.openDay(line.day)
  const posted = await em.transactional(async (inner) => {
    const entry = await postEntry({ ...command, transactionalEm: inner }, scope, ledger.base.id, {
      day, documentDay: line.day, description: (input.description || translate('accounting.bank.recorded', 'Posted from bank statement')).slice(0, 500), reference: { type: BANK_REFERENCE, id: line.id }, lines,
    }, { quiet: true })
    const own = entry.lines.find((saved) => saved.accountId === bank.id)
    if (!own) throw new Error('[internal] the entry has no line on the bank account')
    await match(inner, [own.id], entry.journalEntryId)
    return entry
  })
  await announceEntries(scope, [{ ...posted, type: 'NORMAL', operationDate: day, referenceType: BANK_REFERENCE, referenceId: line.id }])
  return line.id
}
