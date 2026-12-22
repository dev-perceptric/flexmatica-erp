export const metadata = {
  requireAuth: true,
  requireFeatures: ['approvals.view'],
  pageTitle: 'Approvals',
  pageTitleKey: 'approvals.title',
  pageGroup: 'Approvals',
  pageGroupKey: 'approvals.title',
  pagePriority: 60,
  pageOrder: 10,
  icon: 'clipboard-check',
  breadcrumb: [
    { label: 'Approvals', labelKey: 'approvals.title' },
  ],
} as const
