export const metadata = {
  requireAuth: true,
  requireFeatures: ['purchasing.receipts.manage'],
  pageTitle: 'Receiving',
  pageTitleKey: 'purchasing.receiving.title',
  pageGroup: 'Purchasing',
  pageGroupKey: 'purchasing.nav.group',
  pagePriority: 45,
  pageOrder: 30,
  icon: 'package-check',
  breadcrumb: [
    { label: 'Receiving', labelKey: 'purchasing.receiving.title' },
  ],
} as const
