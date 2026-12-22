export const metadata = {
  requireAuth: true,
  requireFeatures: ['approvals.settings.manage'],
  pageTitle: 'Approval rules',
  pageTitleKey: 'approvals.rules.title',
  pageGroup: 'Approvals',
  pageGroupKey: 'approvals.title',
  pagePriority: 60,
  pageOrder: 20,
  icon: 'sliders-horizontal',
  breadcrumb: [
    { label: 'Approvals', labelKey: 'approvals.title', href: '/backend/approvals' },
    { label: 'Approval rules', labelKey: 'approvals.rules.title' },
  ],
} as const
