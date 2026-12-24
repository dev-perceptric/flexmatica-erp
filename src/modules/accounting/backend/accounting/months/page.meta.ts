export const metadata = {
  requireAuth: true,
  requireFeatures: ['accounting.view'],
  pageTitle: 'Accounting periods',
  pageTitleKey: 'accounting.months.title',
  pageGroup: 'Accounting',
  pageGroupKey: 'accounting.title',
  pagePriority: 58,
  pageOrder: 90,
  icon: 'calendar',
  breadcrumb: [
    { label: 'Accounting periods', labelKey: 'accounting.months.title' },
  ],
} as const
