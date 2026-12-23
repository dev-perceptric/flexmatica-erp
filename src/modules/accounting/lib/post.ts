import type { EntityManager } from '@mikro-orm/postgresql'
import { decimalToString } from '@open-mercato/shared/lib/decimal'
import { createLogger } from '@open-mercato/shared/lib/logger'
import type { Resolver, Scope } from '../../../lib/commandScope'
import { withOrderLock } from '../../../lib/orderLock'
import { AccountingBankLine, AccountingBankMatch, AccountingPosting, AccountingSettings } from '../data/entities'
import type { Basis, PostingKind } from '../types'
import { GONE, countPending, readOrphans, readPending, type Pending } from './documents'
import { draftOf, type Draft } from './drafts'
import { announceEntries, loadLedger, postEntry, referenceOf, reverseEntry, systemContext, toLedgerLines, type Ledger, type LedgerLine, type News } from './ledger'
import { Calendar } from './periods'
import { requestRefresh } from './queue'
import { readSettings } from './settings'

const logger = createLogger('accounting')

const BATCH = 100
/** A problem is looked at again when the books are opened, but not on every click. */
const RETRY_AFTER = 60_000

/** English names for the ledger itself. The screens show them in the language of the reader. */
const NAMES: Record<PostingKind, string> = {
  invoice: 'Invoice',
  credit_note: 'Credit note',
  payment_in: 'Payment for order',
  refund: 'Refund for order',
  receipt: 'Goods received',
  bill: 'Supplier bill',
  payment_out: 'Payment of supplier bill',
  shipment: 'Goods sent',
  return: 'Goods returned',
  stock: 'Stock change of',
  cost_change: 'New cost of',
  purchase_difference: 'Price difference on purchase order',
  customer_exchange: 'Exchange difference on a customer order',
  supplier_exchange: 'Exchange difference on a supplier bill',
}
const describe = (kind: PostingKind, number: string | null): string => (number ? `${NAMES[kind]} ${number}` : NAMES[kind].replace(/ of$/, '')).slice(0, 500)

const keyOf = (line: Pick<LedgerLine, 'accountId' | 'amount' | 'foreign'>): string =>
  [line.accountId, decimalToString(line.amount), line.foreign ? `${line.foreign.currencyId} ${decimalToString(line.foreign.amount)}` : ''].join('|')

type EntryNow = { day: string; documentDay: string; number: string | null; lines: Array<Pick<LedgerLine, 'accountId' | 'amount' | 'foreign'>> }

async function readEntry(em: EntityManager, id: string, baseId: string): Promise<EntryNow | null> {
  const rows = await em.execute<Array<{ day: string; document_day: string | null; number: string | null; account_id: string; amount: string; currency_id: string; foreign_amount: string }>>(
    `select to_char(e.operation_date, 'YYYY-MM-DD') as day, to_char(e.document_date, 'YYYY-MM-DD') as document_day, e.document_number as number,
       l.account_id, (l.debit - l.credit)::text as amount, l.currency_id, (case when l.debit > 0 then l.amount_currency else -l.amount_currency end)::text as foreign_amount
     from journal_entries e join journal_entry_lines l on l.journal_entry_id = e.id where e.id = ?`, [id],
  )
  if (!rows.length) return null
  return {
    day: rows[0].day,
    documentDay: rows[0].document_day ?? rows[0].day,
    number: rows[0].number,
    lines: rows.map((row) => ({ accountId: row.account_id, amount: row.amount, ...(row.currency_id === baseId ? {} : { foreign: { currencyId: row.currency_id, amount: row.foreign_amount, rate: '' } }) })),
  }
}

const isSame = (now: EntryNow, day: string, number: string | null, lines: LedgerLine[]): boolean =>
  now.documentDay === day && now.number === number && now.lines.map(keyOf).sort().join() === lines.map(keyOf).sort().join()

const later = (left: string, right: string): string => (left > right ? left : right)

/** Once an entry is taken back, the bank line it was matched with waits for a new match. */
async function releaseMatches(em: EntityManager, scope: Scope, entryId: string): Promise<void> {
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

type Kit = { ctx: Resolver; scope: Scope; ledger: Ledger; settings: Parameters<typeof draftOf>[0]['settings']; calendar: Calendar }

/** Brings the entry of one document up to date. The entry and the note about it are saved together. */
async function postOne({ ctx, scope, ledger, settings, calendar }: Kit, doc: Pending): Promise<void> {
  const root = ctx.resolve<EntityManager>('em').fork()
  const saved = await root.findOne(AccountingPosting, { ...scope, kind: doc.kind, sourceId: doc.id })
  const basis: Basis = saved?.basis ?? {}
  const draft = await draftOf({ em: root, scope, ledger, settings }, doc, basis)
  const now = saved?.entryId ? await readEntry(root, saved.entryId, ledger.base.id) : null
  // What a problem would post is not known, so the entry that is there stays until the problem is gone.
  const entry = draft?.problem ? 'keep' : plan(draft, now, ledger, settings)
  const stays = entry === 'keep'
  const day = entry !== 'keep' && entry ? await calendar.openDay(entry.day) : null
  const back = !stays && now && !draft?.adds ? await calendar.openDay(now.day) : null

  const news: News[] = []
  await root.fork().transactional(async (em) => {
    const row = saved && await em.findOne(AccountingPosting, { id: saved.id })
    const command = systemContext(ctx, scope, em)
    let entryId = stays || draft?.adds ? saved?.entryId ?? null : null
    if (back && saved?.entryId) {
      await releaseMatches(em, scope, saved.entryId)
      const taken = await reverseEntry(command, scope, saved.entryId, back, `Taken back: ${describe(doc.kind, now?.number ?? null)}`, { quiet: true })
      news.push({ ...taken, type: 'REVERSAL', operationDate: back, referenceType: 'journal_entry', referenceId: saved.entryId })
    }
    if (entry && entry !== 'keep' && day) {
      const posted = await postEntry(command, scope, ledger.base.id, {
        day,
        documentDay: entry.day,
        number: entry.number,
        description: describe(doc.kind, entry.number),
        reference: { type: referenceOf(doc.kind), id: doc.id },
        lines: entry.lines,
      }, { quiet: true })
      entryId = posted.journalEntryId
      news.push({ ...posted, type: 'NORMAL', operationDate: day, referenceType: referenceOf(doc.kind), referenceId: doc.id })
    }
    const values = {
      version: doc.version,
      status: draft?.problem ? 'problem' as const : entryId ? 'posted' as const : 'empty' as const,
      day: draft?.day ?? doc.day,
      number: draft?.number ?? saved?.number ?? null,
      groupId: doc.group_id,
      currencyCode: draft?.currency ?? saved?.currencyCode ?? null,
      basis: draft && !draft.problem ? draft.basis : basis,
      problem: draft?.problem ?? null,
      entryId,
    }
    const moment = new Date()
    const changed = !saved || saved.entryId !== entryId || saved.status !== values.status || saved.day !== values.day || (saved.groupId ?? null) !== values.groupId
    if (row) {
      // Orders wait for a real change here. Looking at a problem again is not one.
      em.assign(row, { ...values, checkedAt: moment, ...(changed ? { updatedAt: moment } : {}) })
    } else {
      em.persist(em.create(AccountingPosting, { ...scope, kind: doc.kind, sourceId: doc.id, ...values, checkedAt: moment, createdAt: moment, updatedAt: moment }))
    }
  })
  await announceEntries(scope, news)
}

type Wanted = { day: string; number: string | null; lines: LedgerLine[] }
function plan(draft: Draft | null, now: EntryNow | null, ledger: Ledger, settings: Kit['settings']): Wanted | null | 'keep' {
  if (!draft?.lines.length) return draft?.adds ? 'keep' : null
  const currencyId = ledger.currencies.get(draft.currency)
  const lines = toLedgerLines(draft.lines, settings.accounts, currencyId && draft.basis.rate ? { currencyId, rate: draft.basis.rate } : undefined)
  if (now && !draft.adds && isSame(now, draft.day, draft.number, lines)) return 'keep'
  return { day: draft.day, number: draft.number, lines }
}

/** Matches bank lines with the one journal line that has the same amount, when there is no doubt which one it is. */
export async function matchByAmount(em: EntityManager, scope: Scope): Promise<number> {
  const pairs = await em.execute<Array<{ bank_line_id: string; entry_line_id: string }>>(
    `with open_bank as (select b.id, b.account_id, b.day, b.amount from accounting_bank_lines b where b.tenant_id = ? and b.organization_id = ? and b.status = 'open'),
     pairs as (
       select b.id as bank_line_id, l.id as entry_line_id, count(*) over (partition by b.id) as of_bank, count(*) over (partition by l.id) as of_entry
       from open_bank b
       join journal_entry_lines l on l.account_id = b.account_id
       join journal_entries e on e.id = l.journal_entry_id and e.organization_id = ? and e.type <> 'REVERSAL'
       join ledger_accounts a on a.id = l.account_id
       where (case when a.currency_id is null then l.debit - l.credit when l.debit > 0 then l.amount_currency else -l.amount_currency end) = b.amount
         and e.operation_date between b.day - 7 and b.day + 7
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

export const booksLock = ({ organizationId }: Scope): string => `accounting:${organizationId}`

/**
 * Brings the books up to date with the documents. Every document that changed gets its entry again, so it does not
 * matter which event told us, in which order, or whether one was missed. Stops after `budget` milliseconds and leaves
 * the rest for the background.
 */
export async function refreshBooks(ctx: Resolver, scope: Scope, { budget = 4000, retryNow = false } = {}): Promise<{ waiting: number }> {
  const settings = await readSettings(ctx, scope)
  if (!settings) return { waiting: 0 }
  return withOrderLock(ctx, booksLock(scope), async () => {
    const em = ctx.resolve<EntityManager>('em').fork()
    const ledger = await loadLedger(em, scope)
    if (!ledger) return { waiting: 0 }
    const started = Date.now()
    const ask = { scope, base: ledger.base.code, start: settings.startDay, retryBefore: new Date(started - (retryNow ? 0 : RETRY_AFTER)) }
    const kit: Kit = { ctx, scope, ledger, settings, calendar: await Calendar.open(ctx, scope) }
    const failed = new Set<string>()
    let done = 0
    const work = async (docs: Pending[]): Promise<boolean> => {
      for (const doc of docs) {
        if (Date.now() - started > budget) return false
        try {
          await postOne(kit, doc)
          done += 1
        } catch (error) {
          failed.add(`${doc.kind}:${doc.id}`)
          logger.error('A document could not be added to the books', { kind: doc.kind, sourceId: doc.id, err: error })
          await noteFailure(em.fork(), scope, doc)
        }
      }
      return true
    }
    const gone = await readOrphans(em, ask)
    let more = !(await work(gone.map((doc) => ({ ...doc, version: GONE, group_id: null, posted: true }))))
    while (!more) {
      const docs = (await readPending(em.fork(), ask, BATCH)).filter((doc) => !failed.has(`${doc.kind}:${doc.id}`))
      if (!docs.length) break
      more = !(await work(docs))
    }
    if (done) await matchByAmount(em.fork(), scope)
    await em.nativeUpdate(AccountingSettings, scope, { refreshedAt: new Date() })
    const waiting = more ? await countPending(em.fork(), ask) : 0
    if (waiting) await requestRefresh(scope)
    return { waiting }
  })
}

/** Something unexpected went wrong. People see the document under problems, and it is tried again later. */
async function noteFailure(em: EntityManager, scope: Scope, doc: Pending): Promise<void> {
  const saved = await em.findOne(AccountingPosting, { ...scope, kind: doc.kind, sourceId: doc.id })
  const values = { version: doc.version, status: 'problem' as const, problem: { code: 'failed' }, checkedAt: new Date() }
  if (saved) em.assign(saved, values)
  else em.persist(em.create(AccountingPosting, { ...scope, kind: doc.kind, sourceId: doc.id, day: doc.day, groupId: doc.group_id, basis: {}, ...values, createdAt: new Date(), updatedAt: new Date() }))
  await em.flush()
}
