export const metadata = {
  requireAuth: true,
  requireFeatures: ['accounting.view'],
  pageTitle: 'Balance sheet',
  pageTitleKey: 'accounting.bs.title',
  pageGroup: 'Accounting',
  pageGroupKey: 'accounting.title',
  pagePriority: 58,
  pageOrder: 30,
  icon: 'scale',
  breadcrumb: [
    { label: 'Balance sheet', labelKey: 'accounting.bs.title' },
  ],
} as const
