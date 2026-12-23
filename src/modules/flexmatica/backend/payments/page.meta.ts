export const metadata = {
  requireAuth: true,
  requireFeatures: ['flexmatica.payments.view'],
  pageTitle: 'Payments',
  pageTitleKey: 'flexmatica.payments.title',
  pageGroup: 'Invoices and bills',
  pageGroupKey: 'flexmatica.menu.bills',
  icon: 'banknote',
  breadcrumb: [{ label: 'Payments', labelKey: 'flexmatica.payments.title' }],
} as const
