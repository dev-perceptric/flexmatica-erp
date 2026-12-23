import type { z } from 'zod'
import { defineDocumentCommand, type DocumentChange } from '../../../lib/documentCommands'
import type { Scope } from '../../../lib/commandScope'
import { billCreateSchema, billPaySchema, billUnpaySchema, billUpdateSchema, idSchema, type BillInput } from '../data/validators'
import { emitPurchasingEvent } from '../events'
import { checkBillAgain, loadBill, restoreBill, withoutPayment, withPayment, writeBill } from '../lib/bills'
import { LOCK } from '../lib/shared'
import type { Bill } from '../types'

const shared = {
  resourceKind: 'purchasing.bill',
  lock: LOCK,
  load: loadBill,
  restore: restoreBill,
  checkUndo: checkBillAgain,
  announce: async ({ id, before, after }: DocumentChange<Bill>, scope: Scope) => {
    const bill = (after ?? before) as Bill
    await emitPurchasingEvent(`purchasing.bill.${!before ? 'created' : !after ? 'deleted' : 'updated'}`, {
      ...scope, id, number: bill.number, supplierId: bill.supplierId, orderId: bill.orderId,
      total: bill.total, paid: bill.paid, currencyCode: bill.currencyCode, canceled: Boolean(bill.canceledAt),
    }, { persistent: true })
  },
}

defineDocumentCommand<BillInput, Bill>({
  ...shared,
  id: 'purchasing.bills.create',
  label: { key: 'purchasing.audit.billCreate', fallback: 'Add supplier bill' },
  schema: billCreateSchema,
  run: async (input, kit) => {
    const id = crypto.randomUUID()
    await writeBill(kit, id, input, null)
    return id
  },
})

defineDocumentCommand<z.infer<typeof billUpdateSchema>, Bill>({
  ...shared,
  id: 'purchasing.bills.update',
  label: { key: 'purchasing.audit.billUpdate', fallback: 'Change supplier bill' },
  schema: billUpdateSchema,
  idOf: (input) => input.id,
  run: async (input, kit, before) => {
    if (before?.canceledAt) kit.refuse('purchasing.errors.billCanceled', 'This bill is canceled.')
    await writeBill(kit, input.id, input, before)
    return input.id
  },
})

defineDocumentCommand<{ id: string }, Bill>({
  ...shared,
  id: 'purchasing.bills.cancel',
  label: { key: 'purchasing.audit.billCancel', fallback: 'Cancel supplier bill' },
  schema: idSchema,
  idOf: (input) => input.id,
  run: async ({ id }, kit, before) => {
    const bill = before as Bill
    if (bill.canceledAt) kit.refuse('purchasing.errors.billCanceled', 'This bill is canceled.')
    if (bill.payments.length) kit.refuse('purchasing.errors.billPaid', 'Remove the payments on this bill first.')
    await restoreBill(kit, id, { ...bill, canceledAt: new Date().toISOString() })
    return id
  },
})

defineDocumentCommand<z.infer<typeof billPaySchema>, Bill>({
  ...shared,
  id: 'purchasing.bills.pay',
  label: { key: 'purchasing.audit.billPay', fallback: 'Record payment to supplier' },
  schema: billPaySchema,
  idOf: (input) => input.id,
  run: async ({ id, amount, paidOn, reference }, kit, before) => {
    await restoreBill(kit, id, withPayment(kit, before as Bill, { amount, paidOn, reference: reference ?? null }))
    return id
  },
})

defineDocumentCommand<z.infer<typeof billUnpaySchema>, Bill>({
  ...shared,
  id: 'purchasing.bills.unpay',
  label: { key: 'purchasing.audit.billUnpay', fallback: 'Remove payment to supplier' },
  schema: billUnpaySchema,
  idOf: (input) => input.id,
  run: async ({ id, paymentId }, kit, before) => {
    await restoreBill(kit, id, withoutPayment(kit, before as Bill, paymentId))
    return id
  },
})
