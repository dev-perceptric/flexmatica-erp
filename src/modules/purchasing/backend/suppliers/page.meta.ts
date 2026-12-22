export const metadata = {
  requireAuth: true,
  requireFeatures: ['purchasing.suppliers.view'],
  pageTitle: 'Suppliers',
  pageTitleKey: 'purchasing.suppliers.title',
  pageGroup: 'Purchasing',
  pageGroupKey: 'purchasing.nav.group',
  pagePriority: 45,
  pageOrder: 20,
  icon: 'building-2',
  breadcrumb: [
    { label: 'Suppliers', labelKey: 'purchasing.suppliers.title' },
  ],
} as const
