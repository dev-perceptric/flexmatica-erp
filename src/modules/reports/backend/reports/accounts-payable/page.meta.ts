export const metadata = {
  requireAuth: true,
  requireFeatures: ['reports.money.view'],
  pageTitle: 'Accounts payable',
  pageTitleKey: 'reports.payables.title',
  pageGroup: 'Reports',
  pageGroupKey: 'reports.title',
  pagePriority: 55,
  pageOrder: 60,
  icon: 'credit-card',
  breadcrumb: [
    { label: 'Accounts payable', labelKey: 'reports.payables.title' },
  ],
} as const
