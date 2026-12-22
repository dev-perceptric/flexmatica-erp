export const metadata = {
  requireAuth: true,
  requireFeatures: ['invoicing.settings.manage'],
  pageTitle: 'Invoices',
  pageTitleKey: 'invoicing.list.title',
  pageGroup: 'Module Configs',
  pageGroupKey: 'settings.sections.moduleConfigs',
  pageOrder: 2,
  icon: 'file-text',
  pageContext: 'settings' as const,
  breadcrumb: [{ label: 'Invoices', labelKey: 'invoicing.list.title' }],
} as const
