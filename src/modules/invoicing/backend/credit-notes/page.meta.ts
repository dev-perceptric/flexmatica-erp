export const metadata = {
  requireAuth: true,
  requireFeatures: ['sales.invoices.manage'],
  pageTitle: 'Credit notes',
  pageTitleKey: 'invoicing.creditNote.listTitle',
  pageGroup: 'Sales',
  pageGroupKey: 'customers~sales.nav.group',
  pagePriority: 40,
  pageOrder: 96,
  icon: 'file-minus',
  breadcrumb: [{ label: 'Credit notes', labelKey: 'invoicing.creditNote.listTitle' }],
} as const
