export const metadata = {
  requireAuth: true,
  requireFeatures: ['purchasing.bills.manage'],
  pageTitle: 'Edit supplier bill',
  pageTitleKey: 'purchasing.bills.editTitle',
  pageGroup: 'Purchasing',
  pageGroupKey: 'purchasing.nav.group',
  navHidden: true,
  breadcrumb: [
    { label: 'Supplier bills', labelKey: 'purchasing.bills.title', href: '/backend/supplier-bills' },
    { label: 'Edit supplier bill', labelKey: 'purchasing.bills.editTitle' },
  ],
} as const
