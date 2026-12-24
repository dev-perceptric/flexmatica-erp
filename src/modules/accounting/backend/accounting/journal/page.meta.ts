export const metadata = {
  requireAuth: true,
  requireFeatures: ['accounting.view'],
  pageTitle: 'Journal entries',
  pageTitleKey: 'accounting.entries.title',
  pageGroup: 'Accounting',
  pageGroupKey: 'accounting.title',
  pagePriority: 58,
  pageOrder: 60,
  icon: 'notebook-text',
  breadcrumb: [
    { label: 'Journal entries', labelKey: 'accounting.entries.title' },
  ],
} as const
