import type { InjectionWidgetModule } from '@open-mercato/shared/modules/widgets/injection'
import SidebarSettingsWidget from './widget.client'

const widget: InjectionWidgetModule = {
  metadata: {
    id: 'flexmatica.injection.sidebar-settings',
    title: 'Settings in the menu',
    priority: 100,
  },
  Widget: SidebarSettingsWidget,
}

export default widget
