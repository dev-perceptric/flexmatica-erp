export const metadata = {
  requireAuth: true,
  requireFeatures: ['flexmatica.payments.view'],
  pageTitle: 'Payments',
  pageTitleKey: 'flexmatica.payments.title',
  pageGroup: 'Billing and payments',
  pageGroupKey: 'flexmatica.menu.bills',
  icon: 'banknote',
  breadcrumb: [{ label: 'Payments', labelKey: 'flexmatica.payments.title' }],
} as const
