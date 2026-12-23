import type { EntityManager } from '@mikro-orm/postgresql'
import type { CommandBus, CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { emitLedgerEvent } from '@open-mercato/core/modules/ledger/events'
import { compareDecimals, decimalToString, toDecimal } from '@open-mercato/shared/lib/decimal'
import type { Resolver, Scope } from '../../../lib/commandScope'
import { POSTING_KINDS, SECTIONS, type PostingKind, type Role, type Section } from '../types'
import type { DraftLine } from './rules'

/** An automatic entry points at its document: `accounting.invoice` and the id of the invoice. */
const REFERENCE = 'accounting.'
export const referenceOf = (kind: PostingKind): string => `${REFERENCE}${kind}`
export const kindOf = (reference: string | null): PostingKind | null => POSTING_KINDS.find((kind) => referenceOf(kind) === reference) ?? null
export const BANK_REFERENCE = 'accounting.bank_line'

export const sectionOf = (code: string | null): Section | null =>
  (Object.keys(SECTIONS) as Section[]).find((section) => SECTIONS[section] === code) ?? null

export type LedgerAccount = { id: string; number: string; name: string; typeNumber: string; currencyId: string | null; currency: string | null }
export type Ledger = { base: { id: string; code: string; places: number }; accounts: Map<string, LedgerAccount>; currencies: Map<string, string> }

/** The accounts and currencies of a company. Null while the company has no main currency. */
export async function loadLedger(em: EntityManager, { tenantId, organizationId }: Scope): Promise<Ledger | null> {
  const mine = [tenantId, organizationId]
  const currencies = await em.execute<Array<{ id: string; code: string; decimal_places: number; is_base: boolean }>>(
    'select id, code, decimal_places, is_base from currencies where tenant_id = ? and organization_id = ? and deleted_at is null', mine,
  )
  const base = currencies.find((currency) => currency.is_base)
  if (!base) return null
  const accounts = await em.execute<Array<{ id: string; number: string; description: string | null; type_number: string; currency_id: string | null }>>(
    `select a.id, a.number, a.description, t.number as type_number, a.currency_id from ledger_accounts a join ledger_account_types t on t.id = a.account_type_id
     where a.tenant_id = ? and a.organization_id = ? and a.deleted_at is null order by a.number`, mine,
  )
  return {
    base: { id: base.id, code: base.code, places: Number(base.decimal_places) },
    currencies: new Map(currencies.map((currency) => [currency.code, currency.id])),
    accounts: new Map(accounts.map((account) => [account.id, {
      id: account.id,
      number: account.number,
      name: account.description ?? account.number,
      typeNumber: account.type_number,
      currencyId: account.currency_id,
      currency: currencies.find((currency) => currency.id === account.currency_id)?.code ?? null,
    }])),
  }
}

/** A command that runs for the app itself. `em` makes it part of a transaction that is already open. */
export function systemContext(ctx: Resolver, scope: Scope, em?: EntityManager): CommandRuntimeContext {
  return {
    container: { resolve: ctx.resolve } as CommandRuntimeContext['container'],
    auth: null,
    tenantId: scope.tenantId,
    organizationScope: null,
    selectedOrganizationId: scope.organizationId,
    organizationIds: [scope.organizationId],
    ...(em ? { transactionalEm: em } : {}),
  }
}

export type Posted = { journalEntryId: string; sequenceNumber: number; lines: Array<{ id: string; accountId: string }> }
export type EntryInput = {
  /** The day the entry counts on. */
  day: string
  /** The day of the document, when that is another one. */
  documentDay?: string | null
  number?: string | null
  description: string
  type?: 'NORMAL' | 'OPENING'
  reference?: { type: string; id: string }
  lines: LedgerLine[]
}
export type LedgerLine = { accountId: string; amount: string; foreign?: { currencyId: string; amount: string; rate: string } }

const size = (value: string): string => decimalToString(toDecimal(value).abs())

/** Turns the lines of a posting rule into lines for the ledger, with the account the company chose for each role. */
export function toLedgerLines(lines: DraftLine[], accounts: Record<Role, string>, foreign?: { currencyId: string; rate: string }): LedgerLine[] {
  return lines.map((line) => ({
    accountId: typeof line.account === 'string' ? accounts[line.account] : line.account.id,
    amount: line.amount,
    ...(line.foreign !== undefined && foreign ? { foreign: { ...foreign, amount: line.foreign } } : {}),
  }))
}

/**
 * Runs a command of the ledger. The database refuses any change to an entry, and an entity manager that still knows the
 * entry sends one at its next save, although nothing changed. So each command gets an entity manager that nobody saves
 * again. Whoever calls this tells others about the entry with `announceEntries` once it is final.
 */
async function runLedger<Result>(ctx: CommandRuntimeContext, id: string, input: Record<string, unknown>, quiet: boolean): Promise<Result> {
  const run = async (em: EntityManager): Promise<Result> => {
    const { result } = await ctx.container.resolve<CommandBus>('commandBus').execute<unknown, Result>(id, {
      input,
      ctx: { ...ctx, transactionalEm: em.fork({ keepTransactionContext: true }) },
      ...(quiet ? { metadata: { skipLog: true } } : {}),
    })
    return result
  }
  return ctx.transactionalEm ? run(ctx.transactionalEm as EntityManager) : ctx.container.resolve<EntityManager>('em').fork().transactional(run)
}

/** `quiet` leaves automatic entries out of the history. The document they come from is already in it. */
export async function postEntry(ctx: CommandRuntimeContext, scope: Scope, baseCurrencyId: string, entry: EntryInput, { quiet = false } = {}): Promise<Posted> {
  return runLedger<Posted>(ctx, 'ledger.postJournalEntry', {
    ...scope,
    operationDate: entry.day,
    documentDate: entry.documentDay && entry.documentDay !== entry.day ? entry.documentDay : null,
    documentType: entry.reference?.type ?? null,
    documentNumber: entry.number ?? null,
    description: entry.description,
    type: entry.type ?? 'NORMAL',
    currencyId: baseCurrencyId,
    referenceType: entry.reference?.type ?? null,
    referenceId: entry.reference?.id ?? null,
    lines: entry.lines.map(({ accountId, amount, foreign }) => ({
      accountId,
      [compareDecimals(amount, '0') > 0 ? 'debit' : 'credit']: size(amount),
      ...(foreign ? { currencyId: foreign.currencyId, exchangeRate: foreign.rate, amountCurrency: size(foreign.amount) } : {}),
    })),
  }, quiet)
}

export const reverseEntry = (ctx: CommandRuntimeContext, scope: Scope, entryId: string, day: string, description: string, { quiet = false } = {}): Promise<Posted> =>
  runLedger<Posted>(ctx, 'ledger.reverseJournalEntry', { ...scope, journalEntryId: entryId, operationDate: day, description }, quiet)

export type News = Posted & { type: 'NORMAL' | 'OPENING' | 'REVERSAL'; operationDate: string; referenceType: string | null; referenceId: string | null }

/** Inside a transaction the ledger leaves telling others to whoever saved the entry, because only they know when it is final. */
export async function announceEntries(scope: Scope, news: News[]): Promise<void> {
  for (const entry of news) await emitLedgerEvent('ledger.journal_entry.posted', { ...scope, ...entry }, { persistent: true })
}
