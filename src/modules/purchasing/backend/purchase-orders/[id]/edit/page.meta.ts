export const metadata = {
  requireAuth: true,
  requireFeatures: ['purchasing.orders.manage'],
  pageTitle: 'Edit purchase order',
  pageTitleKey: 'purchasing.orders.editTitle',
  pageGroup: 'Purchasing',
  pageGroupKey: 'purchasing.nav.group',
  navHidden: true,
  breadcrumb: [
    { label: 'Purchase orders', labelKey: 'purchasing.orders.title', href: '/backend/purchase-orders' },
    { label: 'Edit purchase order', labelKey: 'purchasing.orders.editTitle' },
  ],
} as const
