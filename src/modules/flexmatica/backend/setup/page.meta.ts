export const metadata = {
  requireAuth: true,
  requireFeatures: ['flexmatica.setup.manage'],
  pageTitle: 'Setup guide',
  pageTitleKey: 'flexmatica.guide.menu',
  pageGroup: 'Company',
  pageGroupKey: 'flexmatica.settings.1company',
  pageContext: 'settings',
  icon: 'list-checks',
  breadcrumb: [{ label: 'Setup guide', labelKey: 'flexmatica.guide.menu' }],
} as const
