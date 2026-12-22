import type { ModuleSetupConfig } from '@open-mercato/shared/modules/setup'

export const setup: ModuleSetupConfig = {
  defaultRoleFeatures: {
    superadmin: ['reports.*'],
    admin: ['reports.*'],
    employee: ['reports.stock.view'],
  },
}

export default setup
