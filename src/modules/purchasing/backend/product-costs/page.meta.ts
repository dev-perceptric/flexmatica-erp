export const metadata = {
  requireAuth: true,
  requireFeatures: ['purchasing.costs.view'],
  pageTitle: 'Product costs',
  pageTitleKey: 'purchasing.costs.title',
  pageGroup: 'Purchasing',
  pageGroupKey: 'purchasing.nav.group',
  pagePriority: 45,
  pageOrder: 50,
  icon: 'coins',
  breadcrumb: [
    { label: 'Product costs', labelKey: 'purchasing.costs.title' },
  ],
} as const
