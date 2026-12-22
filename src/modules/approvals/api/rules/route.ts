import { NextResponse } from 'next/server'
import type { EntityManager } from '@mikro-orm/postgresql'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { resolverOf } from '../../../../lib/commandScope'
import { baseCurrencyOf } from '../../../../lib/currency'
import { answer, change, companyOf, documented, readBody } from '../../../../lib/http'
import { rulesSchema } from '../../data/validators'
import { loadRules } from '../../lib/rules'
import type { RulesView } from '../../types'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['approvals.view'] },
  PUT: { requireAuth: true, requireFeatures: ['approvals.settings.manage'] },
}

export const GET = (req: Request) =>
  answer(req, async (visit) => {
    const scope = companyOf(visit)
    const ctx = resolverOf(visit.ctx)
    const [rules, currency] = await Promise.all([loadRules({ em: ctx.resolve<EntityManager>('em').fork(), scope }), baseCurrencyOf(ctx, scope)])
    const view: RulesView = { id: scope.organizationId, salesLimit: null, purchaseLimit: null, allowOwn: true, updatedAt: null, ...rules, currency }
    return NextResponse.json(view)
  })

export const PUT = (req: Request) =>
  answer(req, async (visit) => {
    const { organizationId } = companyOf(visit)
    const input = rulesSchema.parse(await readBody(req))
    return change(visit, req, { command: 'approvals.rules.save', input: { ...input, id: organizationId }, kind: 'approvals.rules', id: organizationId, operation: 'update', organizationId })
  })

export const openApi: OpenApiRouteDoc = {
  tag: 'Approvals',
  summary: 'Approval rules',
  methods: {
    GET: { summary: 'See which orders need approval', responses: [documented.one] },
    PUT: { summary: 'Choose which orders need approval', requestBody: { contentType: 'application/json', schema: rulesSchema }, responses: [documented.saved, documented.changed] },
  },
}
