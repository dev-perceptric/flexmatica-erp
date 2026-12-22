export const metadata = {
  requireAuth: true,
  requireFeatures: ['reports.profit.view'],
  pageTitle: 'Profit',
  pageTitleKey: 'reports.profit.title',
  pageGroup: 'Reports',
  pageGroupKey: 'reports.title',
  pagePriority: 55,
  pageOrder: 20,
  icon: 'percent',
  breadcrumb: [
    { label: 'Profit', labelKey: 'reports.profit.title' },
  ],
} as const
