import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { EntityManager } from '@mikro-orm/postgresql'
import { Organization } from '@open-mercato/core/modules/directory/data/entities'
import { runRouteMutationGuards } from '@open-mercato/shared/lib/crud/route-mutation-guard'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, companyOf, errorSchema, readBody } from '../../../../lib/http'
import { readSettings, saveSettings, settingsSchema } from '../../lib/settings'
import type { InvoiceSettingsPage } from '../../types'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['invoicing.settings.manage'] },
  PUT: { requireAuth: true, requireFeatures: ['invoicing.settings.manage'] },
}

export async function GET(req: Request) {
  return answer(req, async (visit) => {
    const scope = companyOf(visit)
    const [settings, company] = await Promise.all([
      readSettings(visit.ctx.container, scope),
      visit.ctx.container.resolve<EntityManager>('em').fork().findOne(Organization, { id: scope.organizationId }),
    ])
    return NextResponse.json({ ...settings, companyName: company?.name ?? '' } satisfies InvoiceSettingsPage)
  })
}

export async function PUT(req: Request) {
  return answer(req, async (visit) => {
    const scope = companyOf(visit)
    const settings = settingsSchema.parse(await readBody(req))
    const guard = await runRouteMutationGuards({
      container: visit.ctx.container,
      req,
      auth: { ...scope, userId: visit.userId },
      input: { resourceKind: 'invoicing.settings', resourceId: scope.organizationId, operation: 'update', mutationPayload: settings },
    })
    if (!guard.ok) return guard.response
    await saveSettings(visit.ctx.container, scope, settings)
    await guard.runAfterSuccess()
    return NextResponse.json(settings)
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'Invoices',
  summary: 'Details printed on every invoice',
  methods: {
    GET: { summary: 'Get invoice settings', responses: [{ status: 200, description: 'Invoice settings', schema: settingsSchema.extend({ companyName: z.string() }) }] },
    PUT: {
      summary: 'Save invoice settings',
      requestBody: { contentType: 'application/json', schema: settingsSchema },
      responses: [
        { status: 200, description: 'Saved', schema: settingsSchema },
        { status: 400, description: 'Invalid values', schema: errorSchema },
      ],
    },
  },
}
