export const metadata = {
  requireAuth: true,
  requireFeatures: ['reports.profit.view'],
  pageTitle: 'Stock value',
  pageTitleKey: 'reports.stockValue.title',
  pageGroup: 'Reports',
  pageGroupKey: 'reports.title',
  pagePriority: 55,
  pageOrder: 30,
  icon: 'package',
  breadcrumb: [
    { label: 'Stock value', labelKey: 'reports.stockValue.title' },
  ],
} as const
