import type { z } from 'zod'
import { defineDocumentCommand, type DocumentChange } from '../../../lib/documentCommands'
import type { Scope } from '../../../lib/commandScope'
import { PurchasingBill, PurchasingOrder } from '../data/entities'
import { idSchema, supplierCreateSchema, supplierUpdateSchema, type SupplierInput } from '../data/validators'
import { emitPurchasingEvent } from '../events'
import { loadSupplier, restoreSupplier, SUPPLIER_ENTITY } from '../lib/suppliers'
import type { Supplier } from '../types'
import { LOCK } from '../lib/shared'

const shared = {
  resourceKind: 'purchasing.supplier',
  lock: LOCK,
  load: loadSupplier,
  restore: restoreSupplier,
  customFieldsOf: SUPPLIER_ENTITY,
  announce: async ({ id, before, after }: DocumentChange<Supplier>, scope: Scope) => {
    await emitPurchasingEvent(`purchasing.supplier.${!before ? 'created' : !after ? 'deleted' : 'updated'}`, {
      ...scope, id, name: (after ?? before)?.name ?? null, isActive: (after ?? before)?.isActive ?? null,
    }, { persistent: true })
  },
}

const fieldsOf = (input: SupplierInput): Omit<Supplier, 'id' | 'custom' | 'updatedAt'> => ({
  name: input.name,
  contactName: input.contactName ?? null,
  email: input.email ?? null,
  phone: input.phone ?? null,
  address: input.address ?? null,
  taxId: input.taxId ?? null,
  paymentDetails: input.paymentDetails ?? null,
  notes: input.notes ?? null,
  currencyCode: input.currencyCode ?? null,
  paymentTermsDays: input.paymentTermsDays,
  isActive: input.isActive,
})

defineDocumentCommand<SupplierInput, Supplier>({
  ...shared,
  id: 'purchasing.suppliers.create',
  label: { key: 'purchasing.audit.supplierCreate', fallback: 'Add supplier' },
  schema: supplierCreateSchema,
  run: async (input, kit) => {
    const id = crypto.randomUUID()
    await restoreSupplier(kit, id, fieldsOf(input))
    return id
  },
})

defineDocumentCommand<z.infer<typeof supplierUpdateSchema>, Supplier>({
  ...shared,
  id: 'purchasing.suppliers.update',
  label: { key: 'purchasing.audit.supplierUpdate', fallback: 'Change supplier' },
  schema: supplierUpdateSchema,
  idOf: (input) => input.id,
  run: async (input, kit) => {
    await restoreSupplier(kit, input.id, fieldsOf(input))
    return input.id
  },
})

defineDocumentCommand<{ id: string }, Supplier>({
  ...shared,
  id: 'purchasing.suppliers.delete',
  label: { key: 'purchasing.audit.supplierDelete', fallback: 'Delete supplier' },
  schema: idSchema,
  idOf: (input) => input.id,
  run: async ({ id }, kit) => {
    const where = { supplierId: id, ...kit.scope, deletedAt: null }
    if ((await kit.em.count(PurchasingOrder, where)) || (await kit.em.count(PurchasingBill, where))) kit.refuse('purchasing.errors.supplierInUse', 'This supplier has purchase orders or bills. Turn the supplier off instead, so you keep the history.')
    await restoreSupplier(kit, id, null)
    return id
  },
})
