import type { z } from 'zod'
import { isAbove } from '../../../lib/amounts'
import { approvalGateOf, type Approvable } from '../../../lib/approvalGate'
import { defineDocumentCommand, type DocumentChange, type Kit } from '../../../lib/documentCommands'
import type { Scope } from '../../../lib/commandScope'
import { PurchasingOrder } from '../data/entities'
import { idSchema, orderCreateSchema, orderUpdateSchema, type OrderInput } from '../data/validators'
import { emitPurchasingEvent } from '../events'
import { hasBills, hasReceipts, isPlaced, loadOrder, ORDER_ENTITY, restoreOrder, writeOrder } from '../lib/orders'
import { LOCK } from '../lib/shared'
import type { Order } from '../types'

const approvable = ({ id, total, currencyCode, exchangeRate }: Pick<Order, 'id' | 'total' | 'currencyCode' | 'exchangeRate'>): Approvable =>
  ({ kind: 'purchase_order', id, total, currencyCode, exchangeRate })

const shared = {
  resourceKind: 'purchasing.order',
  lock: LOCK,
  load: loadOrder,
  restore: restoreOrder,
  announce: async ({ id, before, after }: DocumentChange<Order>, scope: Scope) => {
    const event = !before ? 'created' : !after ? 'deleted' : 'updated'
    const order = after ?? before
    await emitPurchasingEvent(`purchasing.order.${event}`, {
      ...scope, id, number: order?.number ?? null, status: after?.status ?? null, previousStatus: before?.status ?? null,
      supplierId: order?.supplierId ?? null, total: order?.total ?? null, currencyCode: order?.currencyCode ?? null,
    }, { persistent: true })
  },
}

defineDocumentCommand<OrderInput, Order>({
  ...shared,
  id: 'purchasing.orders.create',
  label: { key: 'purchasing.audit.orderCreate', fallback: 'Create purchase order' },
  schema: orderCreateSchema,
  customFieldsOf: ORDER_ENTITY,
  run: async (input, kit) => {
    const id = crypto.randomUUID()
    await writeOrder(kit, id, input, null)
    return id
  },
})

defineDocumentCommand<z.infer<typeof orderUpdateSchema>, Order>({
  ...shared,
  id: 'purchasing.orders.update',
  label: { key: 'purchasing.audit.orderUpdate', fallback: 'Update purchase order' },
  schema: orderUpdateSchema,
  customFieldsOf: ORDER_ENTITY,
  idOf: (input) => input.id,
  run: async (input, kit, before) => {
    if (before && !isPlaced(before) && before.status !== 'draft') {
      kit.refuse('purchasing.errors.orderClosed', 'This purchase order is closed or canceled. Reopen it first.')
    }
    await writeOrder(kit, input.id, input, before)
    if (before && isPlaced(before)) {
      const now = await kit.em.findOneOrFail(PurchasingOrder, { id: input.id, ...kit.scope })
      const isHigher = now.currencyCode !== before.currencyCode || isAbove(now.total, before.total) || isAbove(now.exchangeRate, before.exchangeRate)
      if (isHigher) await approvalGateOf(kit.ctx)?.beforeRaise(kit, approvable(now))
    }
    return input.id
  },
})

/** Moves an order to another status. `next` refuses when the order is not ready for it. */
function defineStep(name: string, label: { key: string; fallback: string }, next: (order: Order, kit: Kit) => Order | null | Promise<Order | null>): void {
  defineDocumentCommand<{ id: string }, Order>({
    ...shared,
    id: `purchasing.orders.${name}`,
    label,
    schema: idSchema,
    idOf: (input) => input.id,
    run: async ({ id }, kit, before) => {
      await restoreOrder(kit, id, await next(before as Order, kit))
      return id
    },
  })
}

const refuseWhenUsed = async (order: Order, kit: Kit): Promise<void> => {
  if (hasReceipts(order) || (await hasBills(kit, order.id))) {
    kit.refuse('purchasing.errors.orderInUse', 'Goods were already received or billed on this purchase order. Cancel those first, or close the order instead.')
  }
}

defineStep('place', { key: 'purchasing.audit.orderPlace', fallback: 'Place purchase order' }, async (order, kit) => {
  if (order.status !== 'draft') kit.refuse('purchasing.errors.notDraft', 'This purchase order was already placed.')
  await approvalGateOf(kit.ctx)?.beforeNextStep(kit, approvable(order))
  return { ...order, status: 'ordered', orderedAt: new Date().toISOString() }
})

defineStep('close', { key: 'purchasing.audit.orderClose', fallback: 'Close purchase order' }, (order, kit) =>
  isPlaced(order)
    ? { ...order, status: 'closed' }
    : kit.refuse('purchasing.errors.notPlaced', 'This purchase order is not open.'))

defineStep('cancel', { key: 'purchasing.audit.orderCancel', fallback: 'Cancel purchase order' }, async (order, kit) => {
  if (!isPlaced(order) && order.status !== 'draft') kit.refuse('purchasing.errors.notPlaced', 'This purchase order is not open.')
  await refuseWhenUsed(order, kit)
  return { ...order, status: 'canceled' }
})

defineStep('reopen', { key: 'purchasing.audit.orderReopen', fallback: 'Reopen purchase order' }, (order, kit) =>
  order.status === 'closed'
    ? { ...order, status: 'ordered' }
    : order.status === 'canceled'
      ? { ...order, status: 'draft', orderedAt: null }
      : kit.refuse('purchasing.errors.notClosed', 'This purchase order is already open.'))

defineStep('delete', { key: 'purchasing.audit.orderDelete', fallback: 'Delete purchase order' }, async (order, kit) => {
  if (order.status !== 'draft' && order.status !== 'canceled') {
    kit.refuse('purchasing.errors.deletePlaced', 'Only drafts and canceled purchase orders can be deleted.')
  }
  await refuseWhenUsed(order, kit)
  return null
})
