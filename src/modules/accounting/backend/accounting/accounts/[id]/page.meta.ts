export const metadata = {
  requireAuth: true,
  requireFeatures: ['accounting.view'],
  pageTitle: 'Account',
  pageTitleKey: 'accounting.fields.account',
  pageGroup: 'Accounting',
  pageGroupKey: 'accounting.title',
  navHidden: true,
  breadcrumb: [
    { label: 'Accounts', labelKey: 'accounting.accounts.title', href: '/backend/accounting/accounts' },
    { label: 'Account', labelKey: 'accounting.fields.account' },
  ],
} as const
