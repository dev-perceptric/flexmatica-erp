import { NextResponse } from 'next/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, documented } from '../../../../lib/http'
import { openBooks, POST_ENTRIES } from '../../lib/routes'
import { suggestOpening } from '../../lib/totals'

export const metadata = { GET: POST_ENTRIES }

export const GET = (req: Request) => answer(req, async (visit) => {
  const { scope } = await openBooks(visit)
  return NextResponse.json(await suggestOpening(visit.ctx.container, scope))
})

export const openApi: OpenApiRouteDoc = {
  tag: 'Accounting',
  summary: 'Opening balances',
  methods: { GET: { summary: 'What the books should start with, worked out from earlier documents', responses: [documented.one, documented.refused] } },
}
