import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { resolverOf } from '../../../../lib/commandScope'
import { answer, companyOf, documented, readBody } from '../../../../lib/http'
import { changeSettings } from '../../lib/settings'
import { readSetup } from '../../lib/steps'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['flexmatica.setup.manage'] },
  PUT: { requireAuth: true, requireFeatures: ['flexmatica.setup.manage'] },
}

const changeSchema = z.strictObject({ hidden: z.boolean() })

export const GET = (req: Request) => answer(req, async (visit) => NextResponse.json(await readSetup(resolverOf(visit.ctx), companyOf(visit))))

export const PUT = (req: Request) =>
  answer(req, async (visit) => {
    const { hidden } = changeSchema.parse(await readBody(req))
    const scope = companyOf(visit)
    const ctx = resolverOf(visit.ctx)
    await changeSettings(ctx, scope, (settings) => ({ ...settings, setupHidden: hidden }))
    return NextResponse.json(await readSetup(ctx, scope))
  })

export const openApi: OpenApiRouteDoc = {
  tag: 'Flexmatica',
  summary: 'First steps in a new company',
  methods: {
    GET: { summary: 'See which steps are done', responses: [documented.one] },
    PUT: { summary: 'Hide or show the steps', requestBody: { contentType: 'application/json', schema: changeSchema }, responses: [documented.one] },
  },
}
