export const metadata = {
  requireAuth: true,
  requireFeatures: ['reports.profit.view'],
  pageTitle: 'Inventory valuation',
  pageTitleKey: 'reports.stockValue.title',
  pageGroup: 'Reports',
  pageGroupKey: 'reports.title',
  pagePriority: 55,
  pageOrder: 30,
  icon: 'package',
  breadcrumb: [
    { label: 'Inventory valuation', labelKey: 'reports.stockValue.title' },
  ],
} as const
