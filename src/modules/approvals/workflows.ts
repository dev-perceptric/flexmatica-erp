import salesWorkflows from '@open-mercato/core/modules/sales/workflows'
import { createWorkflowsModuleConfig } from '@open-mercato/shared/modules/workflows'

// Open Mercato starts its example approval workflow for every new order, whatever the amount, and leaves a task that
// nobody has to do. The rules in this module decide which orders need approval, so that workflow no longer starts by
// itself. People can still start it by hand or copy it. This module loads after sales, so this version is the one used.
export const workflowsConfig = createWorkflowsModuleConfig({
  moduleId: 'approvals',
  workflows: salesWorkflows.workflows
    .filter(({ workflowId }) => workflowId === 'sales.order-approval')
    .map((workflow) => ({ ...workflow, definition: { ...workflow.definition, triggers: [] } })),
})

export default workflowsConfig
