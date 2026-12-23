export const metadata = {
  requireAuth: true,
  requireFeatures: ['accounting.view'],
  pageTitle: 'Entry',
  pageTitleKey: 'accounting.entries.entry',
  pageGroup: 'Accounting',
  pageGroupKey: 'accounting.title',
  navHidden: true,
  breadcrumb: [
    { label: 'Journal', labelKey: 'accounting.entries.title', href: '/backend/accounting/journal' },
    { label: 'Entry', labelKey: 'accounting.entries.entry' },
  ],
} as const
