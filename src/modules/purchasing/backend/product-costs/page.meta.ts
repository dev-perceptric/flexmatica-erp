export const metadata = {
  requireAuth: true,
  requireFeatures: ['purchasing.costs.view'],
  pageTitle: 'Product costing',
  pageTitleKey: 'purchasing.costs.title',
  pageGroup: 'Purchasing',
  pageGroupKey: 'purchasing.nav.group',
  pagePriority: 45,
  pageOrder: 50,
  icon: 'coins',
  breadcrumb: [
    { label: 'Product costing', labelKey: 'purchasing.costs.title' },
  ],
} as const
