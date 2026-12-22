export const metadata = {
  requireAuth: true,
  requireFeatures: ['purchasing.bills.manage'],
  pageTitle: 'Add supplier bill',
  pageTitleKey: 'purchasing.bills.add',
  pageGroup: 'Purchasing',
  pageGroupKey: 'purchasing.nav.group',
  navHidden: true,
  breadcrumb: [
    { label: 'Supplier bills', labelKey: 'purchasing.bills.title', href: '/backend/supplier-bills' },
    { label: 'Add supplier bill', labelKey: 'purchasing.bills.add' },
  ],
} as const
