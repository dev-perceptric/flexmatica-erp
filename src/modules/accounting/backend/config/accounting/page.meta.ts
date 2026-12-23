export const metadata = {
  requireAuth: true,
  requireFeatures: ['accounting.manage'],
  pageTitle: 'Accounting settings',
  pageTitleKey: 'accounting.settings.title',
  pageGroup: 'Company',
  pageGroupKey: 'flexmatica.settings.1company',
  pageContext: 'settings' as const,
  icon: 'book-open',
  breadcrumb: [
    { label: 'Accounting settings', labelKey: 'accounting.settings.title' },
  ],
} as const
