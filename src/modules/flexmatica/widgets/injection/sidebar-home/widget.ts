import type { InjectionWidgetModule } from '@open-mercato/shared/modules/widgets/injection'
import SidebarHomeWidget from './widget.client'

const widget: InjectionWidgetModule = {
  metadata: {
    id: 'flexmatica.injection.sidebar-home',
    title: 'Home in the menu',
    priority: 100,
  },
  Widget: SidebarHomeWidget,
}

export default widget
