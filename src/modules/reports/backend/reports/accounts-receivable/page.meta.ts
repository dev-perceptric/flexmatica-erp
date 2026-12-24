export const metadata = {
  requireAuth: true,
  requireFeatures: ['reports.money.view'],
  pageTitle: 'Accounts receivable',
  pageTitleKey: 'reports.receivables.title',
  pageGroup: 'Reports',
  pageGroupKey: 'reports.title',
  pagePriority: 55,
  pageOrder: 50,
  icon: 'wallet',
  breadcrumb: [
    { label: 'Accounts receivable', labelKey: 'reports.receivables.title' },
  ],
} as const
