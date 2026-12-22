export const metadata = {
  requireAuth: true,
  requireFeatures: ['purchasing.suppliers.view'],
  pageTitle: 'Supplier',
  pageTitleKey: 'purchasing.fields.supplier',
  pageGroup: 'Purchasing',
  pageGroupKey: 'purchasing.nav.group',
  navHidden: true,
  breadcrumb: [
    { label: 'Suppliers', labelKey: 'purchasing.suppliers.title', href: '/backend/suppliers' },
    { label: 'Supplier', labelKey: 'purchasing.fields.supplier' },
  ],
} as const
