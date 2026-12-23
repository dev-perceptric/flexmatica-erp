import type { InjectionWidgetModule } from '@open-mercato/shared/modules/widgets/injection'
import BillAccountsWidget from './widget.client'

const widget: InjectionWidgetModule = {
  metadata: {
    id: 'accounting.injection.bill-accounts',
    title: 'This bill in the books',
    description: 'The account each line of a supplier bill goes to',
    features: ['accounting.view'],
    priority: 50,
  },
  Widget: BillAccountsWidget,
}

export default widget
