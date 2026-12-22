import type { InjectionWidgetModule } from '@open-mercato/shared/modules/widgets/injection'
import ApprovalNoticeWidget from './widget.client'

const widget: InjectionWidgetModule = {
  metadata: {
    id: 'approvals.injection.approval-notice',
    title: 'Approval of this order',
    description: 'Whether the order needs approval, and who gave it',
    priority: 60,
  },
  Widget: ApprovalNoticeWidget,
}

export default widget
