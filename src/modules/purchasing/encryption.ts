import type { ModuleEncryptionMap } from '@open-mercato/shared/modules/encryption'

// Supplier names stay readable, so lists can be searched and sorted by them.
export const defaultEncryptionMaps: ModuleEncryptionMap[] = [
  {
    entityId: 'purchasing:purchasing_supplier',
    fields: ['contact_name', 'email', 'phone', 'address', 'tax_id', 'payment_details', 'notes'].map((field) => ({ field })),
  },
  { entityId: 'purchasing:purchasing_order', fields: [{ field: 'note' }] },
  { entityId: 'purchasing:purchasing_receipt', fields: [{ field: 'note' }] },
  { entityId: 'purchasing:purchasing_bill', fields: [{ field: 'note' }] },
  { entityId: 'purchasing:purchasing_payment', fields: [{ field: 'reference' }] },
]

export default defaultEncryptionMaps
