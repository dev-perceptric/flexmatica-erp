export const metadata = {
  requireAuth: true,
  requireFeatures: ['flexmatica.setup.manage'],
  pageTitle: 'Additional modules',
  pageTitleKey: 'flexmatica.parts.title',
  pageGroup: 'Company',
  pageGroupKey: 'flexmatica.settings.1company',
  pageContext: 'settings',
  icon: 'toggle-right',
  breadcrumb: [
    { label: 'Settings', labelKey: 'backend.nav.settings', href: '/backend/settings' },
    { label: 'Additional modules', labelKey: 'flexmatica.parts.title' },
  ],
} as const
