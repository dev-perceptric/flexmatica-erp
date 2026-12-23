import type { ModuleSetupConfig } from '@open-mercato/shared/modules/setup'

export const setup: ModuleSetupConfig = {
  defaultRoleFeatures: {
    superadmin: ['flexmatica.*'],
    admin: ['flexmatica.*'],
  },
}

export default setup
