import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { resolverOf } from '../../../../lib/commandScope'
import { answer, companyOf, documented, readBody } from '../../../../lib/http'
import { addDefaults } from '../../lib/defaults'
import { changeSettings } from '../../lib/settings'
import { readSetup } from '../../lib/steps'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['flexmatica.setup.manage'] },
  PUT: { requireAuth: true, requireFeatures: ['flexmatica.setup.manage'] },
}

const changeSchema = z.strictObject({ prepare: z.literal(true).optional(), hidden: z.boolean().optional(), orderId: z.uuid().nullable().optional() })

export const GET = (req: Request) => answer(req, async (visit) => NextResponse.json(await readSetup(resolverOf(visit.ctx), companyOf(visit))))

export const PUT = (req: Request) =>
  answer(req, async (visit) => {
    const { prepare, hidden, orderId } = changeSchema.parse(await readBody(req))
    const scope = companyOf(visit)
    const ctx = resolverOf(visit.ctx)
    if (prepare) await addDefaults(visit.ctx.container, scope)
    if (hidden !== undefined || orderId !== undefined) await changeSettings(ctx, scope, (settings) => ({ ...settings, setupHidden: hidden ?? settings.setupHidden, setupOrderId: orderId === undefined ? settings.setupOrderId : orderId }))
    return NextResponse.json(await readSetup(ctx, scope))
  })

export const openApi: OpenApiRouteDoc = {
  tag: 'Flexmatica',
  summary: 'First steps in a new company',
  methods: {
    GET: { summary: 'See which steps are done', responses: [documented.one] },
    PUT: { summary: 'Hide or show the steps, remember the first sale, or add the standard statuses, taxes and currencies to a company that has none', requestBody: { contentType: 'application/json', schema: changeSchema }, responses: [documented.one] },
  },
}
