import type { Page } from '../../lib/lists'

/** What an account is for in automatic entries. The company can point each of them at another account. */
export const ROLES = [
  'bank', 'receivable', 'inventory', 'purchaseTax', 'payable', 'goodsReceived', 'salesTax', 'openingBalances',
  'sales', 'shippingIncome', 'salesCredits', 'costOfGoods', 'stockAdjustments', 'purchaseDifferences', 'expenses', 'exchangeDifferences',
] as const
export type Role = (typeof ROLES)[number]

/** Kinds of accounts, by the code of their ledger group. Each has its own place in the statements. */
export const SECTIONS = { asset: '1', liability: '2', equity: '3', income: '4', costOfSales: '5', expense: '6' } as const
export type Section = keyof typeof SECTIONS

/** Documents and stock changes that end up in the books. The last three follow from the others. */
export const POSTING_KINDS = [
  'invoice', 'credit_note', 'payment_in', 'refund', 'receipt', 'bill', 'payment_out', 'shipment', 'return', 'stock', 'cost_change',
  'purchase_difference', 'customer_exchange', 'supplier_exchange',
] as const
export type PostingKind = (typeof POSTING_KINDS)[number]
/** What an entry was worked out with. A later change to the document keeps these. */
/** One time money was paid back, on the day we first saw it. */
export type RefundPart = { day: string; amount: string; currency: string; rate?: string; entryId?: string | null }

export type Basis = {
  rate?: string
  /** The currency the rate is for. */
  currency?: string
  /** Average cost per product. */
  costs?: Record<string, string>
  /** Expense account per bill line. */
  accounts?: Record<string, string>
  /** Money paid back adds up over time, so each part has an entry of its own. */
  parts?: RefundPart[]
}
export type PostingStatus = 'posted' | 'empty' | 'problem'
export type BankLineStatus = 'open' | 'matched' | 'ignored'

export type Account = {
  id: string
  number: string
  name: string
  typeId: string
  typeName: string
  typeNumber: string
  section: Section | null
  /** The code of the currency, for a bank account that is kept in one currency. */
  currency: string | null
  /** The side that makes it grow. */
  normal: 'debit' | 'credit'
  /** Debit minus credit today, turned so that the usual side is positive. */
  balance: string
  used: boolean
  updatedAt: string
}
export type AccountType = { id: string; number: string; name: string; section: Section; normal: 'debit' | 'credit' }
export type AccountList = { currency: string; items: Account[]; types: AccountType[]; roles: Record<Role, string> }

export type Problem = {
  id: string
  kind: PostingKind
  number: string | null
  day: string | null
  code: string
  values: Record<string, string>
  href: string | null
}

/** One comparison of the books with the documents they came from. */
export type Check = { id: 'receivable' | 'payable' | 'inventory'; books: string; documents: string; difference: string; ok: boolean; href: string }

export type Overview = {
  started: boolean
  currency: string | null
  /** When there is no company currency yet, the books can't start. */
  settings: Settings | null
  /** Documents that still wait for their entry. */
  waiting: number
  figures: { cash: string; owedToYou: string; youOwe: string; profitThisMonth: string; profitThisYear: string } | null
  problems: { total: number; items: Problem[] }
  checks: Check[]
  bank: { open: number }
  /** Without opening balances the books only know what happened since their first day. */
  hasOpening: boolean
  /** Bill lines that still sit in the general expense account. */
  unsorted: { count: number; accountId: string | null }
}

export type Settings = {
  startDay: string
  yearStartMonth: number
  accounts: Record<Role, string>
  methodAccounts: Record<string, string>
  updatedAt: string
}

export type SettingsPage = {
  settings: Settings
  currency: string
  banks: Account[]
  methods: Array<{ id: string; name: string }>
  roles: Array<{ role: Role; choices: Account[] }>
}

export type EntryLine = {
  id: string
  accountId: string
  accountNumber: string
  accountName: string
  debit: string
  credit: string
  /** Only when it differs from the company currency. */
  foreign: { currency: string; amount: string; rate: string } | null
}

export type EntrySummary = {
  id: string
  number: number
  day: string
  /** The day of the document, when the entry had to move to a later month. */
  documentDay: string | null
  kind: PostingKind | null
  documentNumber: string | null
  description: string
  type: 'NORMAL' | 'OPENING' | 'CLOSING' | 'REVERSAL'
  amount: string
  href: string | null
  reversedBy: { id: string; number: number } | null
  reverses: { id: string; number: number } | null
}
export type EntryList = Page<EntrySummary> & { currency: string }
export type EntryView = { currency: string; entry: EntrySummary & { postedAt: string; postedBy: string | null; lines: EntryLine[]; canReverse: boolean } }

export type Period = { id: string; from: string; to: string; locked: boolean; entries: number }

export type StatementRow = {
  id: string
  label: string
  /** `heading` starts a section, `total` closes one, `result` is what the statement is about. */
  look: 'heading' | 'line' | 'total' | 'result'
  href?: string
  day?: string
  values: Array<string | null>
}
/** A column without a label is about a period, and is shown as its dates. */
export type StatementColumn = { label: string; from?: string; to?: string }
export type StatementNote = { text: string; link?: { href: string; label: string } }
export type Statement = { currency: string; columns: StatementColumn[]; rows: StatementRow[]; notes: StatementNote[] }

export type AccountLine = {
  id: string
  entryId: string
  entryNumber: number
  day: string
  kind: PostingKind | null
  documentNumber: string | null
  description: string
  debit: string
  credit: string
  /** The balance after this line, with the usual side of the account as positive. */
  balance: string
}
export type AccountLedger = { currency: string; account: Pick<Account, 'id' | 'number' | 'name' | 'normal' | 'currency'>; opening: string; closing: string; items: AccountLine[]; total: number }

/** Lines to start an opening entry with. The two ids are the accounts every opening entry needs. */
export type Opening = { day: string; exists: boolean; bankId: string; balanceId: string; lines: Array<{ accountId: string; side: 'debit' | 'credit'; amount: string }> }

export type BillAccounts = {
  started: boolean
  entryId: string | null
  lines: Array<{ id: string; name: string; amount: string; currency: string; accountId: string | null; accountName: string | null; canChoose: boolean }>
  choices: Array<{ id: string; number: string; name: string }>
}

/** More than a year of lines for most companies. */
export const MAX_BANK_LINES = 5000
export type BankAccount = { id: string; number: string; name: string; currency: string; balance: string; open: number; lastDay: string | null }
export type BankCandidate = { id: string; entryId: string; entryNumber: number; day: string; kind: PostingKind | null; documentNumber: string | null; description: string; amount: string }
export type BankLine = {
  id: string
  day: string
  amount: string
  description: string
  status: BankLineStatus
  matches: BankCandidate[]
  /** Journal lines with exactly this amount, the closest day first. */
  suggestions: BankCandidate[]
  recorded: boolean
}
export type BankLineList = Page<BankLine> & {
  currency: string
  /** What the books say, and what the lines from the bank add up to on top of what was not matched. */
  summary: { books: string; notInBank: string; notInBooks: string; bank: string }
}
