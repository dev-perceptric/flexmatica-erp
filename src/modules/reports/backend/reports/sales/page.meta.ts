export const metadata = {
  requireAuth: true,
  requireFeatures: ['reports.sales.view'],
  pageTitle: 'Sales',
  pageTitleKey: 'reports.sales.title',
  pageGroup: 'Reports',
  pageGroupKey: 'reports.title',
  pagePriority: 55,
  pageOrder: 10,
  icon: 'trending-up',
  breadcrumb: [
    { label: 'Sales', labelKey: 'reports.sales.title' },
  ],
} as const
