export const metadata = {
  requireAuth: true,
  requireFeatures: ['purchasing.orders.view'],
  pageTitle: 'Purchase orders',
  pageTitleKey: 'purchasing.orders.title',
  pageGroup: 'Purchasing',
  pageGroupKey: 'purchasing.nav.group',
  pagePriority: 45,
  pageOrder: 10,
  icon: 'shopping-cart',
  breadcrumb: [
    { label: 'Purchase orders', labelKey: 'purchasing.orders.title' },
  ],
} as const
