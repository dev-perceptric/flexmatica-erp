export const metadata = {
  requireAuth: true,
  requireFeatures: ['sales.invoices.manage'],
  pageTitle: 'Credit note',
  pageTitleKey: 'invoicing.creditNote.title',
  pageGroup: 'Sales',
  pageGroupKey: 'customers~sales.nav.group',
  navHidden: true,
  breadcrumb: [
    { label: 'Credit notes', labelKey: 'invoicing.creditNote.listTitle', href: '/backend/credit-notes' },
    { label: 'Credit note', labelKey: 'invoicing.creditNote.title' },
  ],
} as const
