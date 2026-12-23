import type { ModuleEncryptionMap } from '@open-mercato/shared/modules/encryption'

// The text of a bank line often names a person.
export const defaultEncryptionMaps: ModuleEncryptionMap[] = [
  { entityId: 'accounting:accounting_bank_line', fields: [{ field: 'description' }] },
]

export default defaultEncryptionMaps
