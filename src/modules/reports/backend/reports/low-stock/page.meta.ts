export const metadata = {
  requireAuth: true,
  requireFeatures: ['reports.stock.view'],
  pageTitle: 'Low stock',
  pageTitleKey: 'reports.lowStock.title',
  pageGroup: 'Reports',
  pageGroupKey: 'reports.title',
  pagePriority: 55,
  pageOrder: 40,
  icon: 'bell',
  breadcrumb: [
    { label: 'Low stock', labelKey: 'reports.lowStock.title' },
  ],
} as const
