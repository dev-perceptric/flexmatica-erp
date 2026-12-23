import { NextResponse } from 'next/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, documented } from '../../../../lib/http'
import { fillMonths, listMonths } from '../../lib/months'
import { openBooks, VIEW } from '../../lib/routes'

export const metadata = { GET: VIEW }

export const GET = (req: Request) => answer(req, async (visit) => {
  const { scope } = await openBooks(visit, { fresh: true })
  await fillMonths(visit.ctx.container, scope)
  return NextResponse.json({ items: await listMonths(visit.ctx.container, scope) })
})

export const openApi: OpenApiRouteDoc = {
  tag: 'Accounting',
  summary: 'Months',
  methods: { GET: { summary: 'List the months of the books', responses: [documented.one, documented.refused] } },
}
