import { NextResponse } from 'next/server'
import type { EntityManager } from '@mikro-orm/postgresql'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, change, documented, readBody } from '../../../../lib/http'
import { settingsSchema } from '../../data/validators'
import { listAccounts } from '../../lib/accounts'
import { sectionsOf } from '../../lib/chart'
import { MANAGE, openBooks } from '../../lib/routes'
import { ROLES, type SettingsPage } from '../../types'

export const metadata = { GET: MANAGE, PUT: MANAGE }

export const GET = (req: Request) => answer(req, async (visit) => {
  const { scope, settings, currency } = await openBooks(visit)
  const [accounts, methods] = await Promise.all([
    listAccounts(visit.ctx.container, scope),
    visit.ctx.container.resolve<EntityManager>('em').fork().execute<SettingsPage['methods']>(
      'select id, name from sales_payment_methods where tenant_id = ? and organization_id = ? and deleted_at is null order by name', [scope.tenantId, scope.organizationId]),
  ])
  const items = accounts?.items ?? []
  const page: SettingsPage = {
    settings,
    currency,
    methods,
    banks: items.filter((account) => account.typeNumber === '100'),
    roles: ROLES.map((role) => ({
      role,
      choices: role === 'bank'
        ? items.filter((account) => account.typeNumber === '100')
        : items.filter((account) => account.section && sectionsOf(role).includes(account.section) && account.typeNumber !== '100' && !account.currency),
    })),
  }
  return NextResponse.json(page)
})

export const PUT = (req: Request) => answer(req, async (visit) => {
  const { scope } = await openBooks(visit)
  return change(visit, req, { command: 'accounting.settings.update', input: settingsSchema.parse(await readBody(req)), kind: 'accounting.settings', id: scope.organizationId, operation: 'update', organizationId: scope.organizationId })
})

export const openApi: OpenApiRouteDoc = {
  tag: 'Accounting',
  summary: 'Accounting settings',
  methods: {
    GET: { summary: 'Get the accounting settings', responses: [documented.one, documented.refused] },
    PUT: { summary: 'Change the accounting settings', requestBody: { contentType: 'application/json', schema: settingsSchema }, responses: [documented.saved, documented.refused] },
  },
}
