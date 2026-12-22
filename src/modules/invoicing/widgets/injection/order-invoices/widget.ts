import type { InjectionWidgetModule } from '@open-mercato/shared/modules/widgets/injection'
import OrderInvoicesWidget from './widget.client'

const widget: InjectionWidgetModule = {
  metadata: {
    id: 'invoicing.injection.order-invoices',
    title: 'Invoices',
    description: 'Invoices made from this order',
    features: ['sales.invoices.manage'],
    priority: 60,
  },
  Widget: OrderInvoicesWidget,
}

export default widget
