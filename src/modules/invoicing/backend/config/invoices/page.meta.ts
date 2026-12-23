export const metadata = {
  requireAuth: true,
  requireFeatures: ['invoicing.settings.manage'],
  pageTitle: 'Company and invoice details',
  pageTitleKey: 'invoicing.settings.pageTitle',
  pageGroup: 'Company',
  pageGroupKey: 'flexmatica.settings.1company',
  pageOrder: 2,
  icon: 'building2',
  pageContext: 'settings' as const,
  breadcrumb: [{ label: 'Company and invoice details', labelKey: 'invoicing.settings.pageTitle' }],
} as const
