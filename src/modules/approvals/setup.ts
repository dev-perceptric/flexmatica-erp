import type { ModuleSetupConfig } from '@open-mercato/shared/modules/setup'

// Staff who work with orders can ask for an approval on the order itself. That needs no permission from this module.
export const setup: ModuleSetupConfig = {
  defaultRoleFeatures: {
    superadmin: ['approvals.*'],
    admin: ['approvals.*'],
  },
}

export default setup
