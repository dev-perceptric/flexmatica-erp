import type { InjectionWidgetModule } from '@open-mercato/shared/modules/widgets/injection'
import CheckedReturnsWidget from './widget.client'

const widget: InjectionWidgetModule = {
  metadata: {
    id: 'stock_shipping.injection.checked-returns',
    title: 'Checked returns',
    description: 'What went back on the shelf from each return',
    features: ['stock_shipping.returns.check'],
    priority: 50,
  },
  Widget: CheckedReturnsWidget,
}

export default widget
