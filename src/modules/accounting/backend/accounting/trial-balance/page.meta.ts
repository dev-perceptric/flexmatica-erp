export const metadata = {
  requireAuth: true,
  requireFeatures: ['accounting.view'],
  pageTitle: 'Trial balance',
  pageTitleKey: 'accounting.tb.title',
  pageGroup: 'Accounting',
  pageGroupKey: 'accounting.title',
  pagePriority: 58,
  pageOrder: 40,
  icon: 'table',
  breadcrumb: [
    { label: 'Trial balance', labelKey: 'accounting.tb.title' },
  ],
} as const
