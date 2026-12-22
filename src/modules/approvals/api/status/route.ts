import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, documented, queryOf } from '../../../../lib/http'
import { kindSchema } from '../../data/validators'
import { readApproval, visibleOrder } from '../../lib/requests'

// Anyone who may see the order may see whether it is approved. `visibleOrder` checks that.
export const metadata = { GET: { requireAuth: true } }

const querySchema = z.object({ kind: kindSchema, recordId: z.uuid() })

export const GET = (req: Request) =>
  answer(req, async (visit) => {
    const { kind, recordId } = querySchema.parse(queryOf(req))
    return NextResponse.json(await readApproval(visit, await visibleOrder(visit, kind, recordId)))
  })

export const openApi: OpenApiRouteDoc = {
  tag: 'Approvals',
  summary: 'The approval of one order',
  methods: { GET: { summary: 'See whether an order needs approval, and who gave it', query: querySchema, responses: [documented.one, documented.missing] } },
}
