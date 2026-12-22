export const metadata = {
  requireAuth: true,
  requireFeatures: ['sales.invoices.manage'],
  pageTitle: 'Invoice',
  pageTitleKey: 'invoicing.sheet.title',
  pageGroup: 'Sales',
  pageGroupKey: 'customers~sales.nav.group',
  navHidden: true,
  breadcrumb: [
    { label: 'Invoices', labelKey: 'invoicing.list.title', href: '/backend/invoices' },
    { label: 'Invoice', labelKey: 'invoicing.sheet.title' },
  ],
} as const
