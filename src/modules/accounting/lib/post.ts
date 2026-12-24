import type { EntityManager } from '@mikro-orm/postgresql'
import { decimalToString } from '@open-mercato/shared/lib/decimal'
import { createLogger } from '@open-mercato/shared/lib/logger'
import type { Resolver, Scope } from '../../../lib/commandScope'
import { withOrderLock } from '../../../lib/orderLock'
import { AccountingPosting, AccountingSettings } from '../data/entities'
import type { Basis, PostingKind, RefundPart } from '../types'
import { GONE, countPending, readOrphans, readPending, type Pending } from './documents'
import { draftOf } from './drafts'
import { announceEntries, loadLedger, postEntry, referenceOf, reverseEntry, systemContext, toLedgerLines, type Ledger, type LedgerLine, type News } from './ledger'
import { matchByAmount, releaseMatches } from './matches'
import { Calendar } from './periods'
import { requestRefresh } from './queue'
import type { DraftLine } from './rules'
import { readSettings } from './settings'

const logger = createLogger('accounting')

/** Finding out what changed takes longer than one entry, so many are read at once. */
const BATCH = 1000
/** A problem is looked at again when the books are opened, but not on every click. */
const RETRY_AFTER = 60_000

/** English names for the ledger itself. The screens show them in the language of the reader. */
const NAMES: Record<PostingKind, string> = {
  invoice: 'Invoice',
  credit_note: 'Credit note',
  payment_in: 'Payment for order',
  refund: 'Refund for order',
  receipt: 'Goods receipt',
  bill: 'Supplier bill',
  payment_out: 'Payment of supplier bill',
  shipment: 'Shipment',
  return: 'Customer return',
  stock: 'Inventory adjustment of',
  cost_change: 'Inventory revaluation of',
  purchase_difference: 'Purchase price variance on purchase order',
  customer_exchange: 'Exchange difference on receivables',
  supplier_exchange: 'Exchange difference on payables',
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

type Kit = { ctx: Resolver; scope: Scope; ledger: Ledger; settings: Parameters<typeof draftOf>[0]['settings']; calendar: Calendar }

type Wanted = { day: string; number: string | null; lines: LedgerLine[] }
/** One entry of a document: the one that is there now, and the one that should be there. */
type Slot = { entryId: string | null; now: EntryNow | null; wanted: Wanted | null | 'keep'; part?: RefundPart }

/** Brings the entries of one document up to date. The entries and the note about them are saved together. */
async function postOne({ ctx, scope, ledger, settings, calendar }: Kit, doc: Pending): Promise<void> {
  const root = ctx.resolve<EntityManager>('em').fork()
  const saved = await root.findOne(AccountingPosting, { ...scope, kind: doc.kind, sourceId: doc.id })
  const basis: Basis = saved?.basis ?? {}
  const draft = await draftOf({ em: root, scope, ledger, settings }, doc, basis)

  const slotFor = async (entryId: string | null, day: string, lines: DraftLine[], used: Pick<Basis, 'rate'>, part?: RefundPart): Promise<Slot> => {
    const now = entryId ? await readEntry(root, entryId, ledger.base.id) : null
    return { entryId, now, part, wanted: draft ? plan({ day, number: draft.number, currency: draft.currency, lines, rate: used.rate }, now, ledger, settings) : now ? null : 'keep' }
  }
  const slots: Slot[] = []
  // What a problem would post is not known, so the entries that are there stay until the problem is gone.
  if (draft?.parts && !draft.problem) for (const { part, lines } of draft.parts) slots.push(await slotFor(part.entryId ?? null, part.day, lines, part, part))
  else if (!draft?.problem) slots.push(await slotFor(saved?.entryId ?? null, draft?.day ?? doc.day, draft?.lines ?? [], draft?.basis ?? {}))

  const steps: Array<{ slot: Slot; back: string | null; day: string | null }> = []
  for (const slot of slots) {
    if (slot.wanted === 'keep') continue
    steps.push({ slot, back: slot.now && slot.entryId ? await calendar.openDay(slot.now.day) : null, day: slot.wanted ? await calendar.openDay(slot.wanted.day) : null })
  }

  const news: News[] = []
  await root.fork().transactional(async (em) => {
    const row = saved && await em.findOne(AccountingPosting, { id: saved.id })
    const command = systemContext(ctx, scope, em)
    const entries = new Map(slots.map((slot) => [slot, slot.entryId]))
    for (const { slot, back, day } of steps) {
      if (back && slot.entryId) {
        await releaseMatches(em, scope, slot.entryId)
        const taken = await reverseEntry(command, scope, slot.entryId, back, `Taken back: ${describe(doc.kind, slot.now?.number ?? null)}`, { quiet: true })
        news.push({ ...taken, type: 'REVERSAL', operationDate: back, referenceType: 'journal_entry', referenceId: slot.entryId })
      }
      entries.set(slot, null)
      if (slot.wanted && slot.wanted !== 'keep' && day) {
        const posted = await postEntry(command, scope, ledger.base.id, {
          day,
          documentDay: slot.wanted.day,
          number: slot.wanted.number,
          description: describe(doc.kind, slot.wanted.number),
          reference: { type: referenceOf(doc.kind), id: doc.id },
          lines: slot.wanted.lines,
        }, { quiet: true })
        entries.set(slot, posted.journalEntryId)
        news.push({ ...posted, type: 'NORMAL', operationDate: day, referenceType: referenceOf(doc.kind), referenceId: doc.id })
      }
    }
    const entryId = draft?.problem ? saved?.entryId ?? null : [...entries.values()].findLast(Boolean) ?? null
    const parts = slots.flatMap((slot) => (slot.part ? [{ ...slot.part, entryId: entries.get(slot) ?? null }] : []))
    const values = {
      version: doc.version,
      status: draft?.problem ? 'problem' as const : entryId ? 'posted' as const : 'empty' as const,
      day: draft?.day ?? doc.day,
      number: draft?.number ?? saved?.number ?? null,
      groupId: doc.group_id,
      currencyCode: draft?.currency ?? saved?.currencyCode ?? null,
      basis: !draft || draft.problem ? basis : { ...draft.basis, ...(draft.parts ? { parts } : {}) },
      problem: draft?.problem ?? null,
      entryId,
    }
    const moment = new Date()
    const changed = !saved || steps.length > 0 || saved.status !== values.status || saved.day !== values.day || (saved.groupId ?? null) !== values.groupId
    if (row) {
      // Orders wait for a real change here. Looking at a problem again is not one.
      em.assign(row, { ...values, checkedAt: moment, ...(changed ? { updatedAt: moment } : {}) })
    } else {
      em.persist(em.create(AccountingPosting, { ...scope, kind: doc.kind, sourceId: doc.id, ...values, checkedAt: moment, createdAt: moment, updatedAt: moment }))
    }
  })
  await announceEntries(scope, news)
}

type Planned = { day: string; number: string | null; currency: string; lines: DraftLine[]; rate?: string }
function plan(draft: Planned, now: EntryNow | null, ledger: Ledger, settings: Kit['settings']): Wanted | null | 'keep' {
  if (!draft.lines.length) return now ? null : 'keep'
  const currencyId = ledger.currencies.get(draft.currency)
  const lines = toLedgerLines(draft.lines, settings.accounts, currencyId && draft.rate ? { currencyId, rate: draft.rate } : undefined)
  if (now && isSame(now, draft.day, draft.number, lines)) return 'keep'
  return { day: draft.day, number: draft.number, lines }
}

export const booksLock = ({ organizationId }: Scope): string => `accounting:${organizationId}`

/** After this long without news from the background, a page does the work itself. */
const BACKGROUND_IS_GONE = 90_000

/** How much is left while the background works through a long list, so a page doesn't have to wait for that. */
async function leftForBackground(ctx: Resolver, scope: Scope): Promise<number> {
  const saved = await ctx.resolve<EntityManager>('em').fork().findOne(AccountingSettings, scope)
  return saved?.waiting && saved.refreshedAt && Date.now() - saved.refreshedAt.getTime() < BACKGROUND_IS_GONE ? saved.waiting : 0
}

/**
 * Brings the books up to date with the documents. Every document that changed gets its entry again, so it does not
 * matter which event told us, in which order, or whether one was missed. Stops after `budget` milliseconds and leaves
 * the rest for the background. A page does not wait while the background is
 * busy with a long list, unless it is `patient`.
 */
export async function refreshBooks(ctx: Resolver, scope: Scope, { budget = 4000, retryNow = false, patient = false } = {}): Promise<{ waiting: number }> {
  const settings = await readSettings(ctx, scope)
  if (!settings) return { waiting: 0 }
  const left = patient ? 0 : await leftForBackground(ctx, scope)
  if (left) return { waiting: left }
  return withOrderLock(ctx, booksLock(scope), async () => {
    const em = ctx.resolve<EntityManager>('em').fork()
    const ledger = await loadLedger(em, scope)
    if (!ledger) return { waiting: 0 }
    const ask = { scope, base: ledger.base.code, start: settings.startDay, retryBefore: new Date(Date.now() - (retryNow ? 0 : RETRY_AFTER)) }
    const kit: Kit = { ctx, scope, ledger, settings, calendar: await Calendar.open(ctx, scope) }
    const failed = new Set<string>()
    let done = 0
    let started = Date.now()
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
    const [gone, first] = await Promise.all([readOrphans(em, ask), readPending(em.fork(), ask, BATCH)])
    // The time for reading is not counted. Otherwise a very large company would never get to the first document.
    started = Date.now()
    let more = !(await work(gone.map((doc) => ({ ...doc, version: GONE, group_id: null, posted: true }))))
    let docs = gone.length ? null : first
    while (!more) {
      docs = (docs ?? await readPending(em.fork(), ask, BATCH)).filter((doc) => !failed.has(`${doc.kind}:${doc.id}`))
      if (!docs.length) break
      more = !(await work(docs))
      docs = null
    }
    if (done) await matchByAmount(em.fork(), scope)
    const waiting = more ? await countPending(em.fork(), ask) : 0
    await em.nativeUpdate(AccountingSettings, scope, { refreshedAt: new Date(), waiting })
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
