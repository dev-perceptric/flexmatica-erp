export const metadata = {
  requireAuth: true,
  requireFeatures: ['accounting.view'],
  pageTitle: 'Profit and loss',
  pageTitleKey: 'accounting.pl.title',
  pageGroup: 'Accounting',
  pageGroupKey: 'accounting.title',
  pagePriority: 58,
  pageOrder: 20,
  icon: 'trending-up',
  breadcrumb: [
    { label: 'Profit and loss', labelKey: 'accounting.pl.title' },
  ],
} as const
