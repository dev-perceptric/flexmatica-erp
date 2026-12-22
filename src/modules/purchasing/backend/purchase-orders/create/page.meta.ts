export const metadata = {
  requireAuth: true,
  requireFeatures: ['purchasing.orders.manage'],
  pageTitle: 'New purchase order',
  pageTitleKey: 'purchasing.orders.new',
  pageGroup: 'Purchasing',
  pageGroupKey: 'purchasing.nav.group',
  navHidden: true,
  breadcrumb: [
    { label: 'Purchase orders', labelKey: 'purchasing.orders.title', href: '/backend/purchase-orders' },
    { label: 'New purchase order', labelKey: 'purchasing.orders.new' },
  ],
} as const
