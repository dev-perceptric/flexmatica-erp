export const metadata = {
  requireAuth: true,
  requireFeatures: ['flexmatica.setup.manage'],
  pageTitle: 'Extra features',
  pageTitleKey: 'flexmatica.parts.title',
  pageGroup: 'Company',
  pageGroupKey: 'flexmatica.settings.1company',
  pageContext: 'settings',
  icon: 'toggle-right',
  breadcrumb: [
    { label: 'Settings', labelKey: 'backend.nav.settings', href: '/backend/settings' },
    { label: 'Extra features', labelKey: 'flexmatica.parts.title' },
  ],
} as const
