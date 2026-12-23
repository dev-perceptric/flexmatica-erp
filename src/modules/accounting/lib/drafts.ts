import type { EntityManager } from '@mikro-orm/postgresql'
import { decimalToString, isZeroDecimal, roundDecimal, sumDecimals } from '@open-mercato/shared/lib/decimal'
import { lineAmount, minus, plus } from '../../../lib/amounts'
import type { Scope } from '../../../lib/commandScope'
import type { Basis, PostingKind, RefundPart, Role, Settings } from '../types'
import { COST_CHANGE, type Pending } from './documents'
import type { Ledger, LedgerAccount } from './ledger'
import { dayBefore } from './periods'
import { billLines, creditNoteLines, invoiceLines, leftoverLines, paymentLines, stockLines, valueOf, type DraftLine, type Money, type StockMove } from './rules'
import { totalsOn } from './totals'

/** The entry a document should have now. Without lines there is nothing to post. */
export type Draft = {
  day: string
  number: string | null
  currency: string
  lines: DraftLine[]
  basis: Basis
  /** A document with more than one entry has them here, and nothing in `lines`. */
  parts?: Array<{ part: RefundPart; lines: DraftLine[] }>
  problem?: { code: string; values?: Record<string, string> }
}
type Kit = { em: EntityManager; scope: Scope; ledger: Ledger; settings: Settings }
type Builder = (kit: Kit, doc: Pending, basis: Basis) => Promise<Draft | null>

class Problem extends Error {
  constructor(readonly code: string, readonly values: Record<string, string> = {}, readonly about: { number?: string | null; currency?: string } = {}) { super(code) }
}

async function one<Row>({ em, scope }: Kit, sql: string, params: unknown[]): Promise<Row | null> {
  const [row] = await em.execute<Row[]>(sql, [...params, scope.tenantId, scope.organizationId])
  return row ?? null
}
const SAME_COMPANY = (table: string) => `${table}.tenant_id = ? and ${table}.organization_id = ?`

/** The rate of that day or the last one before it. When all rates are newer, the first of them. */
export async function rateOn({ em, scope, ledger }: Pick<Kit, 'em' | 'scope' | 'ledger'>, currency: string, day: string): Promise<string | null> {
  const [row] = await em.execute<Array<{ rate: string }>>(
    `select round(r.rate, 8)::text as rate from (
       select e.rate, e.date from exchange_rates e where e.tenant_id = ? and e.organization_id = ? and e.is_active and e.deleted_at is null and e.from_currency_code = ? and e.to_currency_code = ?
       union all
       select 1 / e.rate, e.date from exchange_rates e where e.tenant_id = ? and e.organization_id = ? and e.is_active and e.deleted_at is null and e.rate > 0 and e.from_currency_code = ? and e.to_currency_code = ?
     ) r where r.rate > 0 order by r.date >= (?::date + 1), abs(extract(epoch from (r.date - (?::date + 1)))) limit 1`,
    [scope.tenantId, scope.organizationId, currency, ledger.base.code, scope.tenantId, scope.organizationId, ledger.base.code, currency, day, day],
  )
  return row?.rate ?? null
}

/** The first rate an entry was made with stays, so a later change to the document doesn't move old numbers. */
async function moneyIn(kit: Kit, currency: string, day: string, basis: Basis, number: string | null, given?: string): Promise<Money & { basis: Basis }> {
  const { base } = kit.ledger
  if (currency === base.code) return { rate: '1', foreign: false, places: base.places, basis: {} }
  if (!kit.ledger.currencies.has(currency)) throw new Problem('no_currency', { currency }, { number, currency })
  const rate = given ? decimalToString(roundDecimal(given, 8)) : (basis.currency === currency ? basis.rate : undefined) ?? await rateOn(kit, currency, day)
  if (!rate) throw new Problem('no_rate', { currency }, { number, currency })
  return { rate, foreign: true, places: base.places, basis: { rate, currency } }
}

const BANK_TYPE = '100'

/** The bank account money of this currency lands on. An account that is kept in one currency takes only that one. */
export function bankFor(accounts: LedgerAccount[], usual: string, currency: string, base: string, chosen?: string): LedgerAccount | null {
  const takes = (account: LedgerAccount | undefined) => account && (!account.currency || account.currency === currency) ? account : null
  const byId = (id: string | undefined) => accounts.find((account) => account.id === id)
  const banks = accounts.filter((account) => account.typeNumber === BANK_TYPE)
  return takes(byId(chosen))
    ?? (currency !== base ? banks.find((account) => account.currency === currency) : undefined)
    ?? takes(byId(usual))
    ?? banks.find((account) => !account.currency || account.currency === currency)
    ?? null
}

async function moved(kit: Kit, { amount, currency, day, number, basis, other, method }: { amount: string; currency: string; day: string; number: string | null; basis: Basis; other: 'receivable' | 'payable'; method?: string | null }) {
  const money = await moneyIn(kit, currency, day, basis, number)
  const bank = bankFor([...kit.ledger.accounts.values()], kit.settings.accounts.bank, currency, kit.ledger.base.code, method ? kit.settings.methodAccounts[method] : undefined)
  if (!bank) throw new Problem('no_bank', { currency }, { number, currency })
  return { lines: paymentLines(amount, bank.id, bank.currency === currency && currency !== kit.ledger.base.code, other, money), basis: money.basis }
}

type SalesRow = { number: string; currency: string; net: string; gross: string; shipping: string; live: boolean }
const salesDocument = (table: 'sales_invoices' | 'sales_credit_memos', number: string, linesOf: (row: SalesRow, money: Money) => DraftLine[]): Builder => async (kit, doc, basis) => {
  const row = await one<SalesRow>(kit, `select x.${number} as number, x.currency_code as currency, x.grand_total_net_amount::text as net, x.grand_total_gross_amount::text as gross,
      x.deleted_at is null and x.metadata->'invoicing'->>'canceledAt' is null and lower(coalesce(x.status, '')) not in ('canceled', 'cancelled', 'void', 'voided') as live,
      coalesce((select sum((charge->>'amount')::numeric) from jsonb_array_elements(case when jsonb_typeof(x.metadata->'invoicing'->'charges') = 'array' then x.metadata->'invoicing'->'charges' else '[]'::jsonb end) charge
        where charge->>'kind' = 'shipping'), 0)::text as shipping
    from ${table} x where x.id = ? and ${SAME_COMPANY('x')}`, [doc.id])
  if (!row?.live) return null
  const money = await moneyIn(kit, row.currency, doc.day, basis, row.number)
  return { day: doc.day, number: row.number, currency: row.currency, lines: linesOf(row, money), basis: money.basis }
}

const PAYMENT = `select p.payment_reference as reference, o.order_number as number, p.currency_code as currency, p.payment_method_id as method, p.refunded_amount::text as refunded,
    case when p.captured_amount > 0 then p.captured_amount else p.amount end::text as amount,
    p.deleted_at is null and lower(coalesce(p.status, '')) not in ('failed', 'canceled', 'cancelled')
      and (p.captured_amount > 0 or (p.amount > 0 and lower(coalesce(p.status, '')) not in ('pending', 'authorized'))) as live
  from sales_payments p left join sales_orders o on o.id = p.order_id where p.id = ? and ${SAME_COMPANY('p')}`
type PaymentRow = { number: string | null; currency: string; method: string | null; refunded: string; amount: string; live: boolean }

type BillRow = { number: string; currency: string; rate: string; tax: string; total: string; order_id: string | null; supplier_id: string; live: boolean }
type BillLineRow = { id: string; kind: 'item' | 'shipping'; quantity: string; unit_cost: string; tax_rate: string; is_goods: boolean; order_has_goods: boolean; account_id: string | null; usual_id: string | null }

export const BILL_LINES = `select l.id, l.kind, l.quantity::text, l.unit_cost::text, l.tax_rate::text, coalesce(ol.variant_id is not null, false) as is_goods,
    exists (select 1 from purchasing_order_lines g where g.order_id = b.order_id and g.variant_id is not null) as order_has_goods, a.account_id,
    (select u.account_id from accounting_bill_line_accounts u join ledger_accounts la on la.id = u.account_id and la.deleted_at is null
     where u.supplier_id = b.supplier_id and u.tenant_id = b.tenant_id and u.organization_id = b.organization_id order by u.updated_at desc limit 1) as usual_id
  from purchasing_bill_lines l join purchasing_bills b on b.id = l.bill_id
  left join purchasing_order_lines ol on ol.id = l.order_line_id
  left join accounting_bill_line_accounts a on a.bill_line_id = l.id and a.tenant_id = l.tenant_id and a.organization_id = l.organization_id
  where l.bill_id = ? and l.tenant_id = ? and l.organization_id = ? order by l.position`

/** Where the cost of a bill line goes: goods wait for their delivery, and anything else is an expense. */
export const accountOfBillLine = (line: BillLineRow, before: Basis['accounts'] = {}): Role | { id: string } => {
  if (line.is_goods || (line.kind === 'shipping' && line.order_has_goods)) return 'goodsReceived'
  const chosen = line.account_id ?? before[line.id] ?? line.usual_id
  return chosen ? { id: chosen } : 'expenses'
}

/** The average cost of each product at a moment. Goods from before the first known cost are taken to cost the same. */
async function costsAt({ em, scope }: Kit, variantIds: string[], moment: string): Promise<Record<string, string>> {
  const ids = [...new Set(variantIds)]
  if (!ids.length) return {}
  const cost = (when: string, order: string) => `(select e.average_after from purchasing_cost_entries e where e.variant_id = v.id and e.tenant_id = ? and e.organization_id = ? and e.voided_at is null and e.created_at ${when} ?::timestamptz order by e.created_at ${order}, e.id ${order} limit 1)`
  const mine = [scope.tenantId, scope.organizationId, moment]
  const rows = await em.execute<Array<{ id: string; cost: string | null }>>(
    `select v.id, coalesce(${cost('<=', 'desc')}, ${cost('>', 'asc')})::text as cost from (select unnest(array[${ids.map(() => '?').join(', ')}]::uuid[]) as id) v`,
    [...mine, ...mine, ...ids],
  )
  return Object.fromEntries(rows.flatMap((row) => (row.cost === null ? [] : [[row.id, row.cost]])))
}

type MoveRow = { variant_id: string; quantity: string; moment: string }
async function stockChange(kit: Kit, doc: Pending, basis: Basis, moves: MoveRow[], number: string | null, other: Role): Promise<Draft | null> {
  if (!moves.length) return null
  const list: StockMove[] = moves.map((move) => ({ variantId: move.variant_id, quantity: move.quantity }))
  const costs = { ...await costsAt(kit, list.map((move) => move.variantId), moves[0].moment), ...basis.costs }
  const { value, missing } = valueOf(list, costs)
  const draft = { day: doc.day, number, currency: kit.ledger.base.code, lines: stockLines(value, other, kit.ledger.base.places), basis: { costs } }
  if (!missing.length) return draft
  const names = await kit.em.execute<Array<{ name: string }>>(
    `select coalesce(nullif(v.sku, ''), v.name, p.title) as name from catalog_product_variants v join catalog_products p on p.id = v.product_id where v.id in (${missing.map(() => '?').join(', ')}) order by 1 limit 3`, missing)
  return { ...draft, problem: { code: 'no_cost', values: { products: names.map((row) => row.name).join(', ') } } }
}

const movesOf = (kit: Kit, key: 'shipmentId' | 'returnId', id: string): Promise<MoveRow[]> => kit.em.execute<MoveRow[]>(
  `select m.catalog_variant_id as variant_id, m.quantity::text, m.performed_at::text as moment from wms_inventory_movements m
   where m.metadata->>'${key}' = ? and m.metadata->>'source' = 'stock_shipping' and m.deleted_at is null
     and m.performed_at >= (?::timestamp at time zone 'UTC') and ${SAME_COMPANY('m')} order by m.performed_at, m.id`,
  [id, kit.settings.startDay, kit.scope.tenantId, kit.scope.organizationId],
)

/** What the entries of some documents leave on one account, in the company currency and in the one of the documents. */
async function leftOn(kit: Kit, accountId: string, documents: string, params: unknown[]): Promise<{ amount: string; foreign: string }> {
  const [row] = await kit.em.execute<Array<{ amount: string; foreign: string }>>(
    `select coalesce(sum(l.debit - l.credit), 0)::text as amount, coalesce(sum(case when l.debit > 0 then l.amount_currency else -l.amount_currency end), 0)::text as "foreign"
     from accounting_postings p join journal_entry_lines l on l.organization_id = p.organization_id and l.account_id = ?
       and l.journal_entry_id in (
         select e.id from journal_entries e where e.reference_type = 'accounting.' || p.kind and e.reference_id = p.source_id and e.organization_id = p.organization_id
         union all
         select r.id from journal_entries r join journal_entries e on e.id = r.reference_id and r.reference_type = 'journal_entry'
           where e.reference_type = 'accounting.' || p.kind and e.reference_id = p.source_id and e.organization_id = p.organization_id)
     where p.tenant_id = ? and p.organization_id = ? and ${documents}`,
    [accountId, kit.scope.tenantId, kit.scope.organizationId, ...params],
  )
  return row
}

/** What the opening balances hold for documents of before the start, so an order that began before it can be settled too. */
const atStart = ({ em, scope, ledger, settings }: Kit) => totalsOn(em, scope, ledger, dayBefore(settings.startDay))

/** When a foreign order or bill is settled, a difference between exchange rates can stay behind. */
const exchange = (role: 'receivable' | 'payable', documents: string, times: number): Builder => async (kit, doc) => {
  const [first] = await kit.em.execute<Array<{ currency: string; basis: Basis }>>(
    `select currency_code as currency, basis from accounting_postings p where p.tenant_id = ? and p.organization_id = ? and ${documents} and p.currency_code is not null order by p.day desc, p.updated_at desc limit 1`,
    [kit.scope.tenantId, kit.scope.organizationId, ...Array(times).fill(doc.id)],
  )
  if (!first) return null
  const [posted, before] = await Promise.all([leftOn(kit, kit.settings.accounts[role], documents, Array(times).fill(doc.id)), atStart(kit)[role]('foreign', doc.id)])
  const turn = (value: string) => (role === 'payable' ? decimalToString(minus('0', value)) : value)
  const left = { amount: plus(posted.amount, turn(before.amount)), foreign: plus(posted.foreign, turn(before.foreign)) }
  return { day: doc.day, number: null, currency: first.currency, lines: isZeroDecimal(left.foreign) ? leftoverLines(role, left.amount, 'exchangeDifferences', first.currency) : [], basis: { rate: first.basis.rate, currency: first.currency } }
}

const BUILDERS: Record<PostingKind, Builder> = {
  invoice: salesDocument('sales_invoices', 'invoice_number', invoiceLines),
  credit_note: salesDocument('sales_credit_memos', 'credit_memo_number', creditNoteLines),

  payment_in: async (kit, doc, basis) => {
    const row = await one<PaymentRow>(kit, PAYMENT, [doc.id])
    if (!row?.live) return null
    const { currency, number } = row
    return { day: doc.day, number, currency, ...await moved(kit, { ...row, day: doc.day, basis, other: 'receivable' }) }
  },

  refund: async (kit, doc, basis) => {
    const row = await one<PaymentRow>(kit, PAYMENT, [doc.id])
    const known = basis.parts ?? []
    // When the payment is gone, all its entries go. The parts stay, because undo can bring the payment back.
    if (!row?.live) return { day: doc.day, number: row?.number ?? null, currency: row?.currency ?? known[0]?.currency ?? kit.ledger.base.code, lines: [], basis, parts: known.map((part) => ({ part, lines: [] })) }
    const { number, currency, method } = row
    const more = minus(row.refunded, decimalToString(sumDecimals(known.map((part) => part.amount))))
    const all: RefundPart[] = [...known, ...(isZeroDecimal(more) ? [] : [{ day: doc.day, amount: more, currency }])]
    const parts: NonNullable<Draft['parts']> = []
    for (const part of all) {
      if (part.day < kit.settings.startDay) { parts.push({ part, lines: [] }); continue }
      const { lines, basis: { rate } } = await moved(kit, { amount: decimalToString(minus('0', part.amount)), currency, method, number, day: part.day, basis: part, other: 'receivable' })
      parts.push({ part: { ...part, currency, rate }, lines })
    }
    return { day: parts.at(-1)?.part.day ?? doc.day, number, currency, lines: [], basis, parts }
  },

  receipt: async (kit, doc) => {
    const row = await one<{ number: string; live: boolean; value: string }>(kit, `select r.number, r.canceled_at is null as live,
        coalesce((select sum(round(l.quantity * l.unit_cost, 6)) from purchasing_receipt_lines l where l.receipt_id = r.id), 0)::text as value
      from purchasing_receipts r where r.id = ? and ${SAME_COMPANY('r')}`, [doc.id])
    if (!row?.live) return null
    return { day: doc.day, number: row.number, currency: kit.ledger.base.code, lines: stockLines(row.value, 'goodsReceived', kit.ledger.base.places), basis: {} }
  },

  bill: async (kit, doc, basis) => {
    const row = await one<BillRow>(kit, `select b.number, b.currency_code as currency, b.exchange_rate::text as rate, b.tax::text, b.total::text, b.order_id, b.supplier_id, b.deleted_at is null and b.canceled_at is null as live
      from purchasing_bills b where b.id = ? and ${SAME_COMPANY('b')}`, [doc.id])
    if (!row?.live) return null
    const lines = await kit.em.execute<BillLineRow[]>(BILL_LINES, [doc.id, kit.scope.tenantId, kit.scope.organizationId])
    const money = await moneyIn(kit, row.currency, doc.day, basis, row.number, row.rate)
    const parts = lines.map((line) => ({ amount: lineAmount({ quantity: line.quantity, unitCost: line.unit_cost }, row.currency), taxRate: line.tax_rate, account: accountOfBillLine(line, basis.accounts) }))
    const accounts = Object.fromEntries(parts.flatMap(({ account }, index) => (typeof account === 'string' ? [] : [[lines[index].id, account.id]])))
    return { day: doc.day, number: row.number, currency: row.currency, lines: billLines({ parts, tax: row.tax, total: row.total }, money), basis: { ...money.basis, accounts } }
  },

  payment_out: async (kit, doc, basis) => {
    const row = await one<{ number: string; currency: string; amount: string; live: boolean }>(kit, `select b.number, b.currency_code as currency, p.amount::text, p.deleted_at is null and b.deleted_at is null as live
      from purchasing_payments p join purchasing_bills b on b.id = p.bill_id where p.id = ? and ${SAME_COMPANY('p')}`, [doc.id])
    if (!row?.live) return null
    return { day: doc.day, number: row.number, currency: row.currency, ...await moved(kit, { ...row, amount: decimalToString(minus('0', row.amount)), day: doc.day, basis, other: 'payable' }) }
  },

  shipment: async (kit, doc, basis) => {
    const row = await one<{ number: string }>(kit, `select s.shipment_number as number from sales_shipments s where s.id = ? and ${SAME_COMPANY('s')}`, [doc.id])
    return stockChange(kit, doc, basis, await movesOf(kit, 'shipmentId', doc.id), row?.number ?? null, 'costOfGoods')
  },

  return: async (kit, doc, basis) => {
    const row = await one<{ number: string }>(kit, `select r.return_number as number from sales_returns r where r.id = ? and ${SAME_COMPANY('r')}`, [doc.id])
    return stockChange(kit, doc, basis, await movesOf(kit, 'returnId', doc.id), row?.number ?? null, 'costOfGoods')
  },

  stock: async (kit, doc, basis) => {
    // Stock that was there before anyone counted it is not a profit: goods someone adds by hand, and the first file with stock of a product.
    const move = await one<MoveRow & { sku: string | null; live: boolean; is_first: boolean }>(kit, `select m.catalog_variant_id as variant_id, m.quantity::text, m.performed_at::text as moment, v.sku, m.deleted_at is null as live,
        m.type = 'receipt' or (m.metadata->>'source' = 'csv_import' and not exists (select 1 from wms_inventory_movements x where x.organization_id = m.organization_id and x.catalog_variant_id = m.catalog_variant_id
          and x.deleted_at is null and x.performed_at < m.performed_at and x.metadata->>'importBatchId' is distinct from m.metadata->>'importBatchId')) as is_first
      from wms_inventory_movements m left join catalog_product_variants v on v.id = m.catalog_variant_id where m.id = ? and ${SAME_COMPANY('m')}`, [doc.id])
    if (!move?.live) return null
    return stockChange(kit, doc, basis, [move], move.sku, move.is_first ? 'openingBalances' : 'stockAdjustments')
  },

  cost_change: async (kit, doc) => {
    const step = await one<{ value: string | null; sku: string | null }>(kit, `select v.sku, ${COST_CHANGE}::text as value
      from purchasing_cost_entries e left join catalog_product_variants v on v.id = e.variant_id where e.id = ? and ${SAME_COMPANY('e')}`, [doc.id])
    if (!step) return null
    return { day: doc.day, number: step.sku, currency: kit.ledger.base.code, lines: stockLines(step.value ?? '0', 'stockAdjustments', kit.ledger.base.places), basis: {} }
  },

  purchase_difference: async (kit, doc) => {
    const row = await one<{ number: string; done: boolean }>(kit, `select o.number, not exists (
        select 1 from purchasing_order_lines l where l.order_id = o.id and l.variant_id is not null and
          coalesce((select sum(r.quantity) from purchasing_receipt_lines r join purchasing_receipts h on h.id = r.receipt_id and h.canceled_at is null where r.order_line_id = l.id), 0)
          <> coalesce((select sum(b.quantity) from purchasing_bill_lines b join purchasing_bills h on h.id = b.bill_id and h.canceled_at is null and h.deleted_at is null where b.order_line_id = l.id), 0)
      ) and (o.shipping = 0 or exists (select 1 from purchasing_bill_lines b join purchasing_bills h on h.id = b.bill_id and h.canceled_at is null and h.deleted_at is null where h.order_id = o.id and b.kind = 'shipping')) as done
      from purchasing_orders o where o.id = ? and ${SAME_COMPANY('o')}`, [doc.id])
    if (!row) return null
    const draft = { day: doc.day, number: row.number, currency: kit.ledger.base.code, lines: [], basis: {} }
    if (!row.done) return draft
    const [posted, before] = await Promise.all([leftOn(kit, kit.settings.accounts.goodsReceived, `p.kind in ('bill', 'receipt') and p.group_id = ?`, [doc.id]), atStart(kit).goodsReceived(doc.id)])
    return { ...draft, lines: leftoverLines('goodsReceived', minus(posted.amount, before), 'purchaseDifferences') }
  },

  customer_exchange: exchange('receivable', `p.kind in ('invoice', 'credit_note', 'payment_in', 'refund') and p.group_id = ?`, 1),
  supplier_exchange: exchange('payable', `((p.kind = 'bill' and p.source_id = ?) or (p.kind = 'payment_out' and p.group_id = ?))`, 2),
}

/** Works out the entry a document should have. A problem keeps what is in the books and tells people what is missing. */
export async function draftOf(kit: Kit, doc: Pending, basis: Basis): Promise<Draft | null> {
  try {
    const draft = await BUILDERS[doc.kind](kit, doc, basis)
    // A document that moved to a day before the books start is part of the opening balances.
    return draft && draft.day < kit.settings.startDay && !draft.parts ? null : draft
  } catch (error) {
    if (!(error instanceof Problem)) throw error
    return { day: doc.day, number: error.about.number ?? null, currency: error.about.currency ?? kit.ledger.base.code, lines: [], basis, problem: { code: error.code, values: error.values } }
  }
}

