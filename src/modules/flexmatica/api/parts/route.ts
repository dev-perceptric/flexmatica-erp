import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { EntityManager } from '@mikro-orm/postgresql'
import { Organization } from '@open-mercato/core/modules/directory/data/entities'
import { runRouteMutationGuards } from '@open-mercato/shared/lib/crud/route-mutation-guard'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, companyOf, documented, errorSchema, readBody } from '../../../../lib/http'
import { resolverOf } from '../../../../lib/commandScope'
import { PARTS } from '../../lib/parts'
import { changeSettings, forgetMenu, readSettings } from '../../lib/settings'
import type { PartsView } from '../../types'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['flexmatica.setup.manage'] },
  PUT: { requireAuth: true, requireFeatures: ['flexmatica.setup.manage'] },
}

const changeSchema = z.strictObject({ part: z.enum(PARTS), on: z.boolean() })

export const GET = (req: Request) =>
  answer(req, async (visit) => {
    const scope = companyOf(visit)
    const ctx = resolverOf(visit.ctx)
    const [{ parts }, company] = await Promise.all([
      readSettings(ctx, scope),
      ctx.resolve<EntityManager>('em').fork().findOne(Organization, { id: scope.organizationId, tenant: scope.tenantId }),
    ])
    return NextResponse.json({ parts, companyName: company?.name ?? '' } satisfies PartsView)
  })

export const PUT = (req: Request) =>
  answer(req, async (visit) => {
    const scope = companyOf(visit)
    const { part, on } = changeSchema.parse(await readBody(req))
    const guard = await runRouteMutationGuards({
      container: visit.ctx.container,
      req,
      auth: { ...scope, userId: visit.userId },
      input: { resourceKind: 'flexmatica.parts', resourceId: scope.organizationId, operation: 'update', mutationPayload: { part, on } },
    })
    if (!guard.ok) return guard.response
    const ctx = resolverOf(visit.ctx)
    // One switch at a time, so two people who change different switches don't undo each other.
    const { parts } = await changeSettings(ctx, scope, (settings) => ({ ...settings, parts: PARTS.filter((entry) => (entry === part ? on : settings.parts.includes(entry))) }))
    await forgetMenu(ctx, scope)
    await guard.runAfterSuccess()
    return NextResponse.json({ parts })
  })

export const openApi: OpenApiRouteDoc = {
  tag: 'Flexmatica',
  summary: 'Extra features of a company',
  methods: {
    GET: { summary: 'See which extra features are in the menu', responses: [documented.one] },
    PUT: {
      summary: 'Turn an extra feature on or off',
      requestBody: { contentType: 'application/json', schema: changeSchema },
      responses: [{ status: 200, description: 'The features that are on', schema: z.object({ parts: z.array(z.enum(PARTS)) }) }, { status: 400, description: 'Unknown feature', schema: errorSchema }],
    },
  },
}
