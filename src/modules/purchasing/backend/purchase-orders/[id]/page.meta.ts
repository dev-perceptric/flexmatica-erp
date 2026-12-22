export const metadata = {
  requireAuth: true,
  requireFeatures: ['purchasing.orders.view'],
  pageTitle: 'Purchase order',
  pageTitleKey: 'purchasing.sheet.title',
  pageGroup: 'Purchasing',
  pageGroupKey: 'purchasing.nav.group',
  navHidden: true,
  breadcrumb: [
    { label: 'Purchase orders', labelKey: 'purchasing.orders.title', href: '/backend/purchase-orders' },
    { label: 'Purchase order', labelKey: 'purchasing.sheet.title' },
  ],
} as const
