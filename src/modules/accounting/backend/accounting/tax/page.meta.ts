export const metadata = {
  requireAuth: true,
  requireFeatures: ['accounting.view'],
  pageTitle: 'Tax report',
  pageTitleKey: 'accounting.tax.title',
  pageGroup: 'Accounting',
  pageGroupKey: 'accounting.title',
  pagePriority: 58,
  pageOrder: 50,
  icon: 'receipt',
  breadcrumb: [
    { label: 'Tax report', labelKey: 'accounting.tax.title' },
  ],
} as const
