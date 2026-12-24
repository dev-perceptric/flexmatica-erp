export const metadata = {
  requireAuth: true,
  requireFeatures: ['purchasing.bills.manage'],
  pageTitle: 'New supplier bill',
  pageTitleKey: 'purchasing.bills.add',
  pageGroup: 'Purchasing',
  pageGroupKey: 'purchasing.nav.group',
  navHidden: true,
  breadcrumb: [
    { label: 'Supplier bills', labelKey: 'purchasing.bills.title', href: '/backend/supplier-bills' },
    { label: 'New supplier bill', labelKey: 'purchasing.bills.add' },
  ],
} as const
