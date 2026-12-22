import { lazyDashboardWidget, type DashboardWidgetModule } from '@open-mercato/shared/modules/dashboard/widgets'

const widget: DashboardWidgetModule = {
  metadata: {
    id: 'reports.dashboard.attention',
    title: 'Needs attention',
    description: 'Overdue invoices, bills due soon, products running low and orders waiting for approval.',
    features: ['dashboards.view'],
    defaultSize: 'lg',
    defaultEnabled: true,
    tags: ['reports'],
    category: 'reports',
    icon: 'bell',
    supportsRefresh: true,
  },
  Widget: lazyDashboardWidget(() => import('./widget.client')),
}

export default widget
