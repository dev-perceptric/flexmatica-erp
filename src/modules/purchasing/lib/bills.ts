import { escapeLikePattern } from '@open-mercato/shared/lib/db/escapeLikePattern'
import { findOneWithDecryption, findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import type { Resolver, Scope } from '../../../lib/commandScope'
import type { Kit } from '../../../lib/documentCommands'
import type { Reach, Visit } from '../../../lib/http'
import { PurchasingBill, PurchasingBillLine, PurchasingPayment } from '../data/entities'
import type { BillInput } from '../data/validators'
import type { Bill, BillLine, BillList, BillPayment, BillStatus, BillSummary, BillView, Order } from '../types'
import { readKit } from '../../../lib/documentCommands'
import { isAbove, minus, plus, totalsOf } from '../../../lib/amounts'
import { isPlaced, orderOrRefuse, supplierOrRefuse } from './orders'
import { iso, readPage } from '../../../lib/lists'
import { moneyFor, nextNumber } from './shared'

export async function loadBill({ em, scope }: Kit, id: string): Promise<Bill | null> {
  const bill = await findOneWithDecryption(em, PurchasingBill, { id, ...scope, deletedAt: null }, {}, scope)
  if (!bill) return null
  const [lines, payments] = await Promise.all([
    em.fork().find(PurchasingBillLine, { billId: id, ...scope }, { orderBy: { position: 'asc' } }),
    findWithDecryption(em.fork(), PurchasingPayment, { billId: id, ...scope, deletedAt: null }, { orderBy: { paidOn: 'asc', createdAt: 'asc' } }, scope),
  ])
  return {
    id: bill.id,
    number: bill.number,
    supplierId: bill.supplierId,
    supplierName: bill.supplierName,
    supplierReference: bill.supplierReference ?? null,
    orderId: bill.orderId ?? null,
    currencyCode: bill.currencyCode,
    exchangeRate: bill.exchangeRate,
    billedOn: bill.billedOn,
    dueOn: bill.dueOn,
    subtotal: bill.subtotal,
    tax: bill.tax,
    total: bill.total,
    paid: bill.paid,
    note: bill.note ?? null,
    createdBy: bill.createdBy ?? null,
    createdAt: iso(bill.createdAt),
    canceledAt: iso(bill.canceledAt),
    updatedAt: iso(bill.updatedAt),
    lines: lines.map((line) => ({
      id: line.id,
      orderLineId: line.orderLineId ?? null,
      kind: line.kind,
      position: line.position,
      name: line.name,
      quantity: line.quantity,
      unitCost: line.unitCost,
      taxRate: line.taxRate,
    })),
    payments: payments.map((payment) => ({
      id: payment.id,
      amount: payment.amount,
      paidOn: payment.paidOn,
      reference: payment.reference ?? null,
      createdBy: payment.createdBy ?? null,
      createdAt: iso(payment.createdAt),
    })),
  }
}

/** Puts a bill with its lines and payments in the database exactly as given, or takes it away. Undo uses this too. */
export async function restoreBill({ em, scope, userId }: Kit, id: string, bill: Bill | null): Promise<void> {
  const saved = await em.findOne(PurchasingBill, { id, ...scope })
  if (!bill) {
    if (saved) saved.deletedAt = new Date()
    return
  }
  const { lines, payments, id: _id, createdAt, createdBy, updatedAt: _updatedAt, canceledAt, ...fields } = bill
  const values = {
    ...fields,
    paid: payments.reduce((total, payment) => plus(total, payment.amount), '0'),
    canceledAt: canceledAt ? new Date(canceledAt) : null,
    deletedAt: null,
  }
  if (saved) em.assign(saved, { ...values, updatedAt: new Date() })
  else em.persist(em.create(PurchasingBill, { id, ...scope, ...values, createdBy: createdBy ?? userId, createdAt: createdAt ? new Date(createdAt) : new Date(), updatedAt: new Date() }))

  const savedLines = await em.find(PurchasingBillLine, { billId: id, ...scope })
  for (const line of savedLines) if (!lines.some((entry) => entry.id === line.id)) em.remove(line)
  for (const line of lines) {
    const existing = savedLines.find((entry) => entry.id === line.id)
    if (existing) em.assign(existing, line)
    else em.persist(em.create(PurchasingBillLine, { ...line, billId: id, ...scope }))
  }

  const savedPayments = await em.find(PurchasingPayment, { billId: id, ...scope })
  for (const payment of savedPayments) payment.deletedAt = payments.some((entry) => entry.id === payment.id) ? null : payment.deletedAt ?? new Date()
  for (const payment of payments) {
    if (savedPayments.some((entry) => entry.id === payment.id)) continue
    em.persist(em.create(PurchasingPayment, { ...payment, billId: id, ...scope, createdBy: payment.createdBy ?? userId, createdAt: payment.createdAt ? new Date(payment.createdAt) : new Date(), updatedAt: new Date() }))
  }
}

function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

/** A bill can't charge for more than what was ordered. That catches a supplier, or a colleague, billing twice. */
function checkAgainstOrder(kit: Kit, order: Order, lines: Array<Pick<BillInput['lines'][number], 'orderLineId' | 'kind' | 'quantity'>>, before: Bill | null): void {
  const counted = new Map<string, string>()
  for (const line of lines) if (line.orderLineId) counted.set(line.orderLineId, plus(counted.get(line.orderLineId) ?? '0', line.quantity))
  for (const [lineId, quantity] of counted) {
    const ordered = order.lines.find((line) => line.id === lineId)
    if (!ordered) {
      kit.refuse('purchasing.errors.lineNotFound', 'This order was changed by someone else. Reload the page and try again.', undefined, 409)
      return
    }
    const mine = (before?.lines ?? []).filter((line) => line.orderLineId === lineId).reduce((total, line) => plus(total, line.quantity), '0')
    const left = minus(ordered.quantity, minus(ordered.billed, mine))
    if (isAbove(quantity, left)) {
      kit.refuse('purchasing.errors.billedTooMany', '{name}: only {left} remain to be billed on this order. If the supplier over-delivered, increase the ordered quantity first.', { name: ordered.name, left })
    }
  }
  const shippingLines = lines.filter((line) => line.kind === 'shipping').length
  if (shippingLines > 1 || (shippingLines && order.shippingBilled && !before?.lines.some((line) => line.kind === 'shipping'))) {
    kit.refuse('purchasing.errors.shippingBilled', 'The freight for this order was already billed.')
  }
}

async function refuseTwin({ em, scope, refuse }: Kit, id: string, supplierId: string, reference: string | null | undefined): Promise<void> {
  if (!reference) return
  const [twin] = await em.execute<Array<{ number: string }>>(
    `select number from purchasing_bills where tenant_id = ? and organization_id = ? and supplier_id = ? and lower(supplier_reference) = lower(?)
       and id <> ? and canceled_at is null and deleted_at is null limit 1`,
    [scope.tenantId, scope.organizationId, supplierId, reference, id],
  )
  if (twin) refuse('purchasing.errors.sameReference', 'This bill was already recorded as {number}.', { number: twin.number })
}

const isBillable = (order: Order): boolean => isPlaced(order) || order.status === 'closed'

/** Undo can make a canceled bill count again, or bring back higher quantities. Those must still fit the order. */
export async function checkBillAgain(kit: Kit, target: Bill | null, now: Bill | null): Promise<void> {
  if (!target || target.canceledAt) return
  const counted = now && !now.canceledAt ? now : null
  if (target.orderId) {
    const order = await orderOrRefuse(kit, target.orderId)
    if (!counted && !isBillable(order)) kit.refuse('purchasing.errors.notBillable', 'Place this purchase order before you record a bill for it.')
    checkAgainstOrder(kit, order, target.lines, counted)
  }
  await refuseTwin(kit, target.id, target.supplierId, target.supplierReference)
}

export async function writeBill(kit: Kit, id: string, input: BillInput, before: Bill | null): Promise<void> {
  const supplier = await supplierOrRefuse(kit, input.supplierId)
  const orderId = before ? before.orderId : input.orderId ?? null
  const order = orderId ? await orderOrRefuse(kit, orderId) : null
  if (order) {
    if (!before && !isBillable(order)) kit.refuse('purchasing.errors.notBillable', 'Place this purchase order before you record a bill for it.')
    if (order.supplierId !== supplier.id) kit.refuse('purchasing.errors.otherSupplier', 'This purchase order is from another supplier.')
    checkAgainstOrder(kit, order, input.lines, before)
  } else if (input.lines.some((line) => line.orderLineId)) {
    kit.refuse('purchasing.errors.lineNotFound', 'This order was changed by someone else. Reload the page and try again.', undefined, 409)
  }
  await refuseTwin(kit, id, supplier.id, input.supplierReference)
  const lines = input.lines.map((line, index): BillLine => ({
    id: before?.lines.find((entry) => entry.id === line.id)?.id ?? crypto.randomUUID(),
    orderLineId: line.orderLineId ?? null,
    kind: line.kind,
    position: index + 1,
    name: line.name,
    quantity: line.quantity,
    unitCost: line.unitCost,
    taxRate: line.taxRate,
  }))
  const money = order
    ? { currencyCode: order.currencyCode, exchangeRate: input.exchangeRate ?? before?.exchangeRate ?? order.exchangeRate }
    : await moneyFor(kit, { currencyCode: input.currencyCode ?? before?.currencyCode, exchangeRate: input.exchangeRate ?? ([undefined, before?.currencyCode].includes(input.currencyCode) ? before?.exchangeRate : undefined) }, supplier.currencyCode)
  const totals = totalsOf(lines, '0', money.currencyCode)
  const paid = before?.paid ?? '0'
  if (isAbove(paid, totals.total)) kit.refuse('purchasing.errors.belowPaid', 'The total can’t be lower than the amount already paid.')
  if (before && isAbove(paid, '0') && (before.supplierId !== supplier.id || before.currencyCode !== money.currencyCode)) {
    kit.refuse('purchasing.errors.paidHeader', 'The supplier and currency can’t change after you recorded a payment.')
  }
  const dueOn = input.dueOn ?? addDays(input.billedOn, supplier.paymentTermsDays)
  if (dueOn < input.billedOn) kit.refuse('purchasing.errors.dueBeforeBill', 'The due date can’t be before the bill date.')
  await restoreBill(kit, id, {
    ...(before ?? { id, number: await nextNumber(kit.em, kit.scope, 'bill'), orderId, paid, createdBy: kit.userId, createdAt: null, canceledAt: null, updatedAt: null, payments: [] }),
    supplierId: supplier.id,
    supplierName: supplier.name,
    supplierReference: input.supplierReference ?? null,
    ...money,
    billedOn: input.billedOn,
    dueOn,
    note: input.note ?? null,
    ...totals,
    lines,
  })
}

export function withPayment(kit: Kit, bill: Bill, payment: Omit<BillPayment, 'id' | 'createdBy' | 'createdAt'>): Bill {
  if (bill.canceledAt) kit.refuse('purchasing.errors.billCanceled', 'This bill is canceled.')
  const left = minus(bill.total, bill.paid)
  if (isAbove(payment.amount, left)) kit.refuse('purchasing.errors.overpaid', 'The payment exceeds the balance due on this bill ({left} {currency}).', { left, currency: bill.currencyCode })
  return { ...bill, payments: [...bill.payments, { ...payment, id: crypto.randomUUID(), createdBy: kit.userId, createdAt: null }] }
}

export function withoutPayment(kit: Kit, bill: Bill, paymentId: string): Bill {
  const payments = bill.payments.filter((payment) => payment.id !== paymentId)
  if (payments.length === bill.payments.length) kit.refuse('purchasing.errors.paymentNotFound', 'This payment was already removed.', undefined, 404)
  return { ...bill, payments }
}

export const BILL_STATUS = `case when b.canceled_at is not null then 'canceled' when b.total - b.paid <= 0 then 'paid'
  when b.due_on < current_date then 'overdue' when b.paid > 0 then 'partly_paid' else 'unpaid' end`

export const BILL_SORT = { number: 'x.number', supplierName: 'lower(x.supplier_name)', billedOn: 'x.billed_on', dueOn: 'x.due_on', total: 'x.total', due: 'x.due' } as const

export type BillQuery = {
  page: number
  pageSize: number
  search?: string
  status?: BillStatus
  /** Every bill that still has something to pay. */
  open?: boolean
  supplierId?: string
  orderId?: string
  id?: string
  sortField: keyof typeof BILL_SORT
  sortDir: 'asc' | 'desc'
}

type BillRow = {
  id: string
  organization_id: string
  number: string
  supplier_id: string
  supplier_name: string
  supplier_reference: string | null
  order_id: string | null
  order_number: string | null
  currency_code: string
  billed_day: string
  due_day: string
  total_text: string
  paid_text: string
  due_text: string
  status: BillStatus
  updated_at: string
}

export async function listBills(ctx: Resolver, reach: Reach, query: BillQuery): Promise<BillList> {
  const where: Array<[string, ...unknown[]]> = []
  if (query.id) where.push(['x.id = ?', query.id])
  if (query.status) where.push(['x.status = ?', query.status])
  if (query.open) where.push([`x.status in ('unpaid', 'partly_paid', 'overdue')`])
  if (query.supplierId) where.push(['x.supplier_id = ?', query.supplierId])
  if (query.orderId) where.push(['x.order_id = ?', query.orderId])
  if (query.search) {
    const term = `%${escapeLikePattern(query.search)}%`
    where.push(['(x.number ilike ? or x.supplier_name ilike ? or x.supplier_reference ilike ? or x.order_number ilike ?)', term, term, term, term])
  }
  const page = await readPage<BillRow>(ctx, reach, {
    from: `select b.*, o.number as order_number, to_char(b.billed_on, 'YYYY-MM-DD') as billed_day, to_char(b.due_on, 'YYYY-MM-DD') as due_day,
        b.total::text as total_text, b.paid::text as paid_text, ${BILL_STATUS} as status,
        case when b.canceled_at is null then b.total - b.paid else 0 end as due,
        (case when b.canceled_at is null then b.total - b.paid else 0 end)::text as due_text
      from purchasing_bills b left join purchasing_orders o on o.id = b.order_id where b.deleted_at is null`,
    where,
    orderBy: `${BILL_SORT[query.sortField]} ${query.sortDir === 'asc' ? 'asc' : 'desc'}, x.created_at desc, x.id`,
    page: query.page,
    pageSize: query.pageSize,
  })
  return {
    ...page,
    items: page.items.map((row): BillSummary => ({
      id: row.id,
      number: row.number,
      supplierId: row.supplier_id,
      supplierName: row.supplier_name,
      supplierReference: row.supplier_reference,
      orderId: row.order_id,
      orderNumber: row.order_number,
      currencyCode: row.currency_code,
      billedOn: row.billed_day,
      dueOn: row.due_day,
      total: row.total_text,
      paid: row.paid_text,
      due: row.due_text,
      status: row.status,
      updatedAt: iso(row.updated_at),
    })),
  }
}

export async function readBill(visit: Visit, scope: Scope, id: string): Promise<BillView | null> {
  const [bill, { items: [summary] }] = await Promise.all([
    loadBill(readKit(visit, scope), id),
    listBills(visit.ctx.container, visit.reach, { id, page: 1, pageSize: 1, sortField: 'number', sortDir: 'asc' }),
  ])
  return bill && summary ? { ...bill, status: summary.status, due: summary.due, orderNumber: summary.orderNumber } : null
}
