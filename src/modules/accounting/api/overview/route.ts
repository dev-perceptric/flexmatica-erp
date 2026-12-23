import { NextResponse } from 'next/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, companyOf, documented } from '../../../../lib/http'
import { readOverview } from '../../lib/overview'
import { refreshBooks } from '../../lib/post'
import { VIEW } from '../../lib/routes'
import { readSettings } from '../../lib/settings'

export const metadata = { GET: VIEW }

export const GET = (req: Request) => answer(req, async (visit) => {
  const scope = companyOf(visit)
  const { container } = visit.ctx
  const { waiting } = await refreshBooks(container, scope)
  return NextResponse.json(await readOverview(container, scope, await readSettings(container, scope), waiting))
})

export const openApi: OpenApiRouteDoc = {
  tag: 'Accounting',
  summary: 'How the books are doing',
  methods: { GET: { summary: 'Get the main figures, problems and checks', responses: [documented.one] } },
}
