import { defineDocumentCommand, type DocumentChange, type Kit } from '../../../lib/documentCommands'
import type { Scope } from '../../../lib/commandScope'
import { idSchema, receiptCreateSchema, type ReceiptInput } from '../data/validators'
import { emitPurchasingEvent } from '../events'
import { checkReceiptAgain, loadReceipt, restoreReceipt, writeReceipt } from '../lib/receipts'
import { syncReceiptStock } from '../lib/receiving'
import { LOCK } from '../lib/shared'
import type { Receipt } from '../types'

const counts = (receipt: Receipt | null) => receipt !== null && !receipt.canceledAt

const shared = {
  resourceKind: 'purchasing.receipt',
  lock: LOCK,
  load: loadReceipt,
  restore: restoreReceipt,
  checkUndo: checkReceiptAgain,
  afterSave: (kit: Kit, { before, after }: DocumentChange<Receipt>) => syncReceiptStock(kit, before, after),
  announce: async ({ id, before, after }: DocumentChange<Receipt>, scope: Scope) => {
    if (counts(before) === counts(after)) return
    const receipt = (after ?? before) as Receipt
    await emitPurchasingEvent(counts(after) ? 'purchasing.receipt.created' : 'purchasing.receipt.canceled', {
      ...scope, id, number: receipt.number, orderId: receipt.orderId, variantIds: [...new Set(receipt.lines.map((line) => line.variantId))],
    }, { persistent: true })
  },
}

defineDocumentCommand<ReceiptInput, Receipt>({
  ...shared,
  id: 'purchasing.receipts.create',
  label: { key: 'purchasing.audit.receiptCreate', fallback: 'Post goods receipt' },
  schema: receiptCreateSchema,
  run: (input, kit) => writeReceipt(kit, input),
})

defineDocumentCommand<{ id: string }, Receipt>({
  ...shared,
  id: 'purchasing.receipts.cancel',
  label: { key: 'purchasing.audit.receiptCancel', fallback: 'Cancel goods receipt' },
  schema: idSchema,
  idOf: (input) => input.id,
  run: async ({ id }, kit, before) => {
    if (before?.canceledAt) kit.refuse('purchasing.errors.receiptCanceled', 'This goods receipt was already canceled.')
    await restoreReceipt(kit, id, { ...(before as Receipt), canceledAt: new Date().toISOString() }, before)
    return id
  },
})
