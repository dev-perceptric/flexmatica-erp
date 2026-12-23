export const metadata = {
  requireAuth: true,
  requireFeatures: ['accounting.post'],
  pageTitle: 'Add entry',
  pageTitleKey: 'accounting.entries.add',
  pageGroup: 'Accounting',
  pageGroupKey: 'accounting.title',
  navHidden: true,
  breadcrumb: [
    { label: 'Journal', labelKey: 'accounting.entries.title', href: '/backend/accounting/journal' },
    { label: 'Add entry', labelKey: 'accounting.entries.add' },
  ],
} as const
