import type { ModuleSetupConfig } from '@open-mercato/shared/modules/setup'
import { addDefaults } from './lib/defaults'

export const setup: ModuleSetupConfig = {
  defaultRoleFeatures: {
    superadmin: ['flexmatica.*'],
    admin: ['flexmatica.*'],
  },
  onOrganizationCreated: ({ container, tenantId, organizationId }) => addDefaults(container, { tenantId, organizationId }),
}

export default setup
