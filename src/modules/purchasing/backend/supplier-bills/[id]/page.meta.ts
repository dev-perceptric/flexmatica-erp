export const metadata = {
  requireAuth: true,
  requireFeatures: ['purchasing.bills.view'],
  pageTitle: 'Supplier bill',
  pageTitleKey: 'purchasing.bills.one',
  pageGroup: 'Purchasing',
  pageGroupKey: 'purchasing.nav.group',
  navHidden: true,
  breadcrumb: [
    { label: 'Supplier bills', labelKey: 'purchasing.bills.title', href: '/backend/supplier-bills' },
    { label: 'Supplier bill', labelKey: 'purchasing.bills.one' },
  ],
} as const
