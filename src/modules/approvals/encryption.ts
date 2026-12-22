import type { ModuleEncryptionMap } from '@open-mercato/shared/modules/encryption'

export const defaultEncryptionMaps: ModuleEncryptionMap[] = [
  { entityId: 'approvals:approval_request', fields: [{ field: 'note' }, { field: 'reason' }] },
]

export default defaultEncryptionMaps
