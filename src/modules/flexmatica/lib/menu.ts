import { createRequestContainer } from '@open-mercato/shared/lib/di/container'
import { applyDashboardWidgetOverrides, applyNavGroupOrderOverrides, applyPageRouteOverrides, type PageRouteOverridesMap } from '@open-mercato/shared/modules/overrides'
import type { Part } from './parts'
import { readSettings } from './settings'

/** A group of pages. With a `part`, it shows only for companies that turned that part on. */
type Section = { key: string; name: string; part?: Part; pages: string[] }

/**
 * The menu, from top to bottom. The keys of groups that Open Mercato already has stay the same, so a menu that someone
 * arranged for themselves keeps working. Their names are in `src/i18n`.
 */
const MENU: Section[] = [
  { key: 'customers~sales.nav.group', name: 'Sales', pages: ['/backend/sales/quotes', '/backend/sales/orders', '/backend/sales/channels', '/backend/sales/channels/offers'] },
  { key: 'purchasing.nav.group', name: 'Purchasing', pages: ['/backend/purchase-orders', '/backend/suppliers'] },
  { key: 'wms.nav.group', name: 'Inventory', pages: ['/backend/wms/inventory', '/backend/receiving', '/backend/wms/movements', '/backend/wms/warehouses', '/backend/wms/locations'] },
  { key: 'catalog.nav.group', name: 'Products', pages: ['/backend/catalog/products', '/backend/catalog/services', '/backend/catalog/categories', '/backend/catalog/prices', '/backend/product-costs'] },
  { key: 'customers.nav.group', name: 'Customers', pages: ['/backend/customers/companies', '/backend/customers/people', '/backend/customers/deals', '/backend/customers/deals/pipeline', '/backend/customers/deals/timeline', '/backend/customers/deals/map', '/backend/calendar', '/backend/customer-tasks'] },
  { key: 'flexmatica.menu.bills', name: 'Billing and payments', pages: ['/backend/invoices', '/backend/credit-notes', '/backend/supplier-bills', '/backend/payments'] },
  { key: 'reports.title', name: 'Reports', pages: ['/backend/reports/sales', '/backend/reports/profit', '/backend/reports/stock-value', '/backend/reports/low-stock', '/backend/reports/accounts-receivable', '/backend/reports/accounts-payable'] },
  { key: 'accounting.title', name: 'Accounting', pages: ['', '/profit-and-loss', '/balance-sheet', '/trial-balance', '/tax', '/journal', '/accounts', '/bank', '/months'].map((page) => `/backend/accounting${page}`) },
  { key: 'approvals.title', name: 'Approvals', pages: ['/backend/approvals', '/backend/approvals/rules'] },
  { key: 'flexmatica.menu.warehouse', name: 'Warehouse management', part: 'warehouse_details', pages: ['/backend/wms', '/backend/wms/asns', '/backend/wms/receiving', '/backend/wms/putaway', '/backend/wms/zones', '/backend/wms/lots', '/backend/wms/reservations'] },
  { key: 'staff.nav.group', name: 'Employees', part: 'staff', pages: ['/backend/staff/teams', '/backend/staff/team-members', '/backend/staff/team-roles', '/backend/staff/leave-requests', '/backend/staff/my-leave-requests', '/backend/staff/my-availability'] },
  { key: 'staff.time_tracking.nav.group', name: 'Time tracking', part: 'time_tracking', pages: ['', '/projects', '/board', '/support', '/entries', '/timesheet', '/reports', '/settings'].map((page) => `/backend/staff/time-tracking${page}`) },
  { key: 'resources.nav.group', name: 'Resource planning', part: 'resources', pages: ['/backend/resources/resources', '/backend/resources/resource-types'] },
  { key: 'documents.nav.group', name: 'Documents', part: 'documents', pages: ['/backend/documents', '/backend/documents/templates', '/backend/storage/attachments'] },
  { key: 'checkout.nav.group', name: 'Payment links', part: 'payment_links', pages: ['/backend/checkout/pay-links', '/backend/checkout/templates', '/backend/checkout/transactions'] },
  { key: 'messages.nav.group', name: 'Messages', part: 'messages', pages: ['/backend/messages', '/backend/communication_channels/channels'] },
  { key: 'phone_calls.nav.group', name: 'Phone calls', part: 'phone_calls', pages: ['/backend/phone_calls'] },
  { key: 'workflows.module.name', name: 'Workflow automation', part: 'automations', pages: ['/backend/definitions', '/backend/definitions/visual-editor', '/backend/instances', '/backend/instances/failure-queue', '/backend/work-inbox', '/backend/events', '/backend/rules', '/backend/sets', '/backend/logs'] },
  { key: 'inbox_ops.nav.group', name: 'AI Inbox Actions', part: 'ai', pages: ['/backend/inbox-ops'] },
  { key: 'warranty_claims.nav.group', name: 'Warranty claims', part: 'warranty', pages: ['', '/registrations', '/troubleshooting-guides', '/vendor-policies', '/settings'].map((page) => `/backend/warranty_claims${page}`) },
  { key: 'eudr.nav.group', name: 'EUDR compliance', part: 'eudr', pages: ['', '/statements', '/risk-assessments', '/evidence-submissions', '/product-mappings', '/plots'].map((page) => `/backend/eudr${page}`) },
]

/** Settings. Open Mercato sorts these by key, so the number in the key gives the order. */
const SETTINGS: Section[] = [
  { key: 'flexmatica.settings.1company', name: 'Company', pages: ['/backend/setup', '/backend/config/invoices', '/backend/config/accounting', '/backend/directory/branding', '/backend/directory/organizations', '/backend/directory/tenants', '/backend/config/features', '/backend/sidebar-customization'] },
  { key: 'flexmatica.settings.2people', name: 'Users', pages: ['/backend/users', '/backend/roles', '/backend/notifications/user-preferences'] },
  { key: 'flexmatica.settings.3sales', name: 'Sales and catalog', pages: ['/backend/config/sales', '/backend/config/catalog', '/backend/config/customers', '/backend/config/customers/pipeline-stages', '/backend/config/customers/deals'] },
  { key: 'flexmatica.settings.4money', name: 'Currencies', pages: ['/backend/currencies', '/backend/exchange-rates', '/backend/config/currency-fetching'] },
  { key: 'flexmatica.settings.5fields', name: 'Custom fields', pages: ['/backend/entities/system', '/backend/entities/user', '/backend/config/dictionaries', '/backend/config/translations'] },
  { key: 'flexmatica.settings.6connections', name: 'Integrations', pages: ['/backend/integrations', '/backend/webhooks', '/backend/api-keys', '/backend/data-sync'] },
  { key: 'flexmatica.settings.7history', name: 'Audit', pages: ['/backend/audit-logs'] },
  { key: 'flexmatica.settings.8portal', name: 'Customer portal', part: 'customer_portal', pages: ['/backend/customer_accounts/users', '/backend/customer_accounts/roles', '/backend/customer_accounts/settings', '/backend/customer_accounts/settings/domain'] },
  { key: 'flexmatica.settings.9ai', name: 'AI', part: 'ai', pages: ['settings', 'agents', 'runs', 'playground', 'usage', 'allowlist', 'moderation-flags', 'pending-actions', 'legacy'].map((page) => `/backend/config/ai-assistant/${page}`) },
  { key: 'flexmatica.settings.9parts', name: 'Additional modules', part: 'warehouse_details', pages: ['/backend/config/wms'] },
  { key: 'flexmatica.settings.9parts', name: 'Additional modules', part: 'staff', pages: ['/backend/planner/availability-rulesets'] },
  { key: 'flexmatica.settings.9parts', name: 'Additional modules', part: 'payment_links', pages: ['/backend/payment-gateways', '/backend/payment-gateways/reconciliations'] },
  { key: 'flexmatica.settings.9parts', name: 'Additional modules', part: 'automations', pages: ['/backend/config/workflows'] },
  {
    key: 'flexmatica.settings.9technical',
    name: 'Technical',
    part: 'technical',
    pages: [
      '/backend/config/system-status', '/backend/config/cache', '/backend/config/module-telemetry', '/backend/config/search', '/backend/query-indexes', '/backend/config/scheduled-jobs',
      '/backend/config/encryption', '/backend/config/attachments', '/backend/config/notifications', '/backend/config/settings', '/backend/devices', '/backend/push_notifications', '/backend/push_notifications/send',
      '/backend/feature-toggles/global', '/backend/feature-toggles/overrides', '/backend/docs', '/backend/config/modules', '/backend/config/queues-status', '/backend/config/legal-entity',
    ],
  },
]

/** Every list has its own button for a new record, so the menu doesn't repeat them. */
const NOT_IN_MENU = [
  '/backend/sales/documents/create', '/backend/sales/channels/create', '/backend/catalog/products/create', '/backend/catalog/services/create', '/backend/catalog/categories/create', '/backend/catalog/prices/create',
  '/backend/customers/companies/create', '/backend/customers/people/create', '/backend/customers/deals/create', '/backend/staff/teams/create', '/backend/resources/resources/create',
  '/backend/resources/resource-types/create', '/backend/currencies/create', '/backend/exchange-rates/create', '/backend/roles/create', '/backend/users/create', '/backend/entities/user/create',
  '/backend/feature-toggles/global/create', '/backend/definitions/create', '/backend/rules/create', '/backend/sets/create', '/backend/warranty_claims/create',
  '/backend/content/legal-documents', '/backend/warranty_claims/registrations/create', '/backend/warranty_claims/troubleshooting-guides/create', '/backend/warranty_claims/vendor-policies/create',
]

const LEDGER_PAGES = [
  'accounts', 'accounts/create', 'accounts/[id]', 'account-types', 'account-types/create', 'account-types/[id]', 'journal-entries', 'journal-entries/[id]',
  'fiscal-periods', 'fiscal-periods/create', 'fiscal-periods/generate',
]

type Context = { auth?: { tenantId?: string | null; orgId?: string | null } | null }

// The menu asks this for each page with the same context, so the settings are read once for the whole menu.
const asked = new WeakMap<object, Promise<Part[]>>()

function partsFor(context: Context): Promise<Part[]> {
  const known = asked.get(context)
  if (known) return known
  const { tenantId, orgId } = context.auth ?? {}
  const parts = tenantId && orgId
    ? createRequestContainer().then((container) => readSettings(container, { tenantId, organizationId: orgId })).then(({ parts }) => parts)
    : Promise.resolve([])
  asked.set(context, parts)
  return parts
}

const placed = (sections: Section[], pageContext: 'main' | 'settings'): PageRouteOverridesMap =>
  Object.fromEntries(sections.flatMap(({ key, name, part, pages }, section) => pages.map((page, index) => {
    const order = section * 100 + index
    return [page, {
      metadata: {
        pageGroup: name,
        pageGroupKey: key,
        pageOrder: order,
        pagePriority: order,
        pageContext,
        ...(part ? { visible: async (context: Context) => (await partsFor(context)).includes(part) } : {}),
      },
    }]
  })))

/** Runs once when the server starts, before the pages are registered. */
export function applyMenu(): void {
  applyNavGroupOrderOverrides(MENU.map(({ key }) => key))
  // Most companies don't use warranty claims, so the home page of a new user doesn't start with them.
  applyDashboardWidgetOverrides({ 'warranty_claims:claims-queue:widget': null })
  applyPageRouteOverrides({
    ...placed(MENU, 'main'),
    ...placed(SETTINGS, 'settings'),
    ...Object.fromEntries(NOT_IN_MENU.map((page) => [page, { metadata: { navHidden: true } }])),
    // Those pages are the legal texts of Open Mercato's own demo site.
    '/terms': null,
    '/privacy': null,
    // The accounting module has its own pages for these, with the right accounts and words for every country.
    ...Object.fromEntries(LEDGER_PAGES.map((page) => [`/backend/ledger/${page}`, null])),
    // New companies are added by an admin, so there is no page to sign up.
    '/onboarding': null,
    '/onboarding/preparing': null,
    '/quote/[token]': { load: () => import('../components/SharedQuotePage').then((page) => page.default) },
  })
}
