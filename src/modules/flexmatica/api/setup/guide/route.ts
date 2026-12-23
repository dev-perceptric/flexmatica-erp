import { NextResponse } from 'next/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { resolverOf } from '../../../../../lib/commandScope'
import { answer, companyOf, documented } from '../../../../../lib/http'
import { readGuide } from '../../../lib/guide'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['flexmatica.setup.manage'] },
}

export const GET = (req: Request) => answer(req, async (visit) => NextResponse.json(await readGuide(resolverOf(visit.ctx), companyOf(visit), visit.userId)))

export const openApi: OpenApiRouteDoc = {
  tag: 'Flexmatica',
  summary: 'What the setup page needs',
  methods: { GET: { summary: 'See what a new company already has', responses: [documented.one] } },
}
