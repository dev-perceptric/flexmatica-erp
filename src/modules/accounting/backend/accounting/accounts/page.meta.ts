export const metadata = {
  requireAuth: true,
  requireFeatures: ['accounting.view'],
  pageTitle: 'Accounts',
  pageTitleKey: 'accounting.accounts.title',
  pageGroup: 'Accounting',
  pageGroupKey: 'accounting.title',
  pagePriority: 58,
  pageOrder: 70,
  icon: 'list-tree',
  breadcrumb: [
    { label: 'Accounts', labelKey: 'accounting.accounts.title' },
  ],
} as const
