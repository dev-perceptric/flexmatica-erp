export const metadata = {
  requireAuth: true,
  requireFeatures: ['accounting.view'],
  pageTitle: 'Accounting',
  pageTitleKey: 'accounting.title',
  pageGroup: 'Accounting',
  pageGroupKey: 'accounting.title',
  pagePriority: 58,
  pageOrder: 10,
  icon: 'book-open',
  breadcrumb: [
    { label: 'Accounting', labelKey: 'accounting.title' },
  ],
} as const
