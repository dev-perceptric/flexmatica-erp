export const metadata = {
  requireAuth: true,
  requireFeatures: ['purchasing.suppliers.manage'],
  pageTitle: 'Add supplier',
  pageTitleKey: 'purchasing.suppliers.add',
  pageGroup: 'Purchasing',
  pageGroupKey: 'purchasing.nav.group',
  navHidden: true,
  breadcrumb: [
    { label: 'Suppliers', labelKey: 'purchasing.suppliers.title', href: '/backend/suppliers' },
    { label: 'Add supplier', labelKey: 'purchasing.suppliers.add' },
  ],
} as const
