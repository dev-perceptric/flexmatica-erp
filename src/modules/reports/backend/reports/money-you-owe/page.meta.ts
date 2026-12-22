export const metadata = {
  requireAuth: true,
  requireFeatures: ['reports.money.view'],
  pageTitle: 'Money you owe',
  pageTitleKey: 'reports.payables.title',
  pageGroup: 'Reports',
  pageGroupKey: 'reports.title',
  pagePriority: 55,
  pageOrder: 60,
  icon: 'credit-card',
  breadcrumb: [
    { label: 'Money you owe', labelKey: 'reports.payables.title' },
  ],
} as const
