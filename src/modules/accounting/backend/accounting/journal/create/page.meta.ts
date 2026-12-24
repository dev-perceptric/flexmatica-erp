export const metadata = {
  requireAuth: true,
  requireFeatures: ['accounting.post'],
  pageTitle: 'New journal entry',
  pageTitleKey: 'accounting.entries.add',
  pageGroup: 'Accounting',
  pageGroupKey: 'accounting.title',
  navHidden: true,
  breadcrumb: [
    { label: 'Journal entries', labelKey: 'accounting.entries.title', href: '/backend/accounting/journal' },
    { label: 'New journal entry', labelKey: 'accounting.entries.add' },
  ],
} as const
