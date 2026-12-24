export const metadata = {
  requireAuth: true,
  requireFeatures: ['accounting.view'],
  pageTitle: 'Journal entry',
  pageTitleKey: 'accounting.entries.entry',
  pageGroup: 'Accounting',
  pageGroupKey: 'accounting.title',
  navHidden: true,
  breadcrumb: [
    { label: 'Journal entries', labelKey: 'accounting.entries.title', href: '/backend/accounting/journal' },
    { label: 'Journal entry', labelKey: 'accounting.entries.entry' },
  ],
} as const
