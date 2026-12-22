import type { InjectionWidgetModule } from '@open-mercato/shared/modules/widgets/injection'
import ReturnedGoodsWidget from './widget.client'

const widget: InjectionWidgetModule = {
  metadata: {
    id: 'stock_shipping.injection.returned-goods',
    title: 'Returned goods to check',
    description: 'Goods customers sent back that still need a check',
    features: ['stock_shipping.returns.check'],
    priority: 50,
  },
  Widget: ReturnedGoodsWidget,
}

export default widget
