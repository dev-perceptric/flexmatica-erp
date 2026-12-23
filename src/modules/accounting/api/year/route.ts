import { NextResponse } from 'next/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, documented } from '../../../../lib/http'
import { openBooks, VIEW } from '../../lib/routes'

export const metadata = { GET: VIEW }

export const GET = (req: Request) => answer(req, async (visit) => {
  const { settings: { startDay, yearStartMonth }, currency } = await openBooks(visit)
  return NextResponse.json({ startDay, yearStartMonth, currency })
})

export const openApi: OpenApiRouteDoc = {
  tag: 'Accounting',
  summary: 'The financial year',
  methods: { GET: { summary: 'Get when the books and the financial year start', responses: [documented.one, documented.refused] } },
}
