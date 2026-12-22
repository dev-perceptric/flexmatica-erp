import type { ModuleSetupConfig } from '@open-mercato/shared/modules/setup'
import { WMS_OPERATOR_ROLE, WMS_SUPERVISOR_ROLE } from '@open-mercato/core/modules/wms/lib/roleFeatures'

const CHECK = 'stock_shipping.returns.check'

export const setup: ModuleSetupConfig = {
  defaultRoleFeatures: {
    superadmin: ['stock_shipping.*'],
    admin: ['stock_shipping.*'],
    employee: [CHECK],
    [WMS_OPERATOR_ROLE]: [CHECK],
    [WMS_SUPERVISOR_ROLE]: [CHECK],
  },
}

export default setup
