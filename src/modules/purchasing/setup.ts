import type { ModuleSetupConfig } from '@open-mercato/shared/modules/setup'
import { WMS_OPERATOR_ROLE, WMS_SUPERVISOR_ROLE } from '@open-mercato/core/modules/wms/lib/roleFeatures'

const RECEIVING = ['purchasing.suppliers.view', 'purchasing.orders.view', 'purchasing.receipts.manage']

// Purchasing shows what everything costs, so other staff only see it after an admin gives them the permission.
export const setup: ModuleSetupConfig = {
  defaultRoleFeatures: {
    superadmin: ['purchasing.*'],
    admin: ['purchasing.*'],
    [WMS_OPERATOR_ROLE]: RECEIVING,
    [WMS_SUPERVISOR_ROLE]: RECEIVING,
  },
}

export default setup
