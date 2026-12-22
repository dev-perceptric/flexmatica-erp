export const metadata = {
  requireAuth: true,
  requireFeatures: ['sales.invoices.manage'],
  pageTitle: 'Invoices',
  pageTitleKey: 'invoicing.list.title',
  pageGroup: 'Sales',
  pageGroupKey: 'customers~sales.nav.group',
  pagePriority: 40,
  pageOrder: 95,
  icon: 'file-text',
  breadcrumb: [{ label: 'Invoices', labelKey: 'invoicing.list.title' }],
} as const
