export const metadata = {
  requireAuth: true,
  requireFeatures: ['reports.money.view'],
  pageTitle: 'Money owed to you',
  pageTitleKey: 'reports.receivables.title',
  pageGroup: 'Reports',
  pageGroupKey: 'reports.title',
  pagePriority: 55,
  pageOrder: 50,
  icon: 'wallet',
  breadcrumb: [
    { label: 'Money owed to you', labelKey: 'reports.receivables.title' },
  ],
} as const
