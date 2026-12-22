export const metadata = {
  requireAuth: true,
  requireFeatures: ['purchasing.bills.view'],
  pageTitle: 'Supplier bills',
  pageTitleKey: 'purchasing.bills.title',
  pageGroup: 'Purchasing',
  pageGroupKey: 'purchasing.nav.group',
  pagePriority: 45,
  pageOrder: 40,
  icon: 'receipt',
  breadcrumb: [
    { label: 'Supplier bills', labelKey: 'purchasing.bills.title' },
  ],
} as const
