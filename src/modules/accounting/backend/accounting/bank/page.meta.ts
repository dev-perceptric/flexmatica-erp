export const metadata = {
  requireAuth: true,
  requireFeatures: ['accounting.view'],
  pageTitle: 'Bank',
  pageTitleKey: 'accounting.bank.title',
  pageGroup: 'Accounting',
  pageGroupKey: 'accounting.title',
  pagePriority: 58,
  pageOrder: 80,
  icon: 'landmark',
  breadcrumb: [
    { label: 'Bank', labelKey: 'accounting.bank.title' },
  ],
} as const
