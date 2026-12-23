import { NextResponse } from 'next/server'
import { z } from 'zod'
import { isForeignTenantActor } from '@open-mercato/core/modules/sales/lib/publicQuoteTenantScope'
import { getAuthFromRequest } from '@open-mercato/shared/lib/auth/server'
import { createRequestContainer } from '@open-mercato/shared/lib/di/container'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { errorSchema } from '../../../../../lib/http'
import { readSharedQuote } from '../../../lib/sharedQuote'

// Open to anyone with the link that was emailed to the customer.
export const metadata = { GET: { requireAuth: false } }

export async function GET(req: Request, { params }: { params: { token: string } | Promise<{ token: string }> }) {
  const { token } = await params
  const [container, { translate }] = await Promise.all([createRequestContainer(), resolveTranslations()])
  const found = z.uuid().safeParse(token).success ? await readSharedQuote(container, token) : null
  // Someone signed in to another account sees nothing, just like in Open Mercato's own answer for this link.
  if (!found || isForeignTenantActor(await getAuthFromRequest(req), found.tenantId)) {
    return NextResponse.json({ error: translate('flexmatica.quote.notFound', 'This link does not work anymore.') }, { status: 404 })
  }
  return NextResponse.json(found.view, { headers: { 'cache-control': 'private, no-store' } })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'Flexmatica',
  summary: 'A quote shared with a customer',
  methods: {
    GET: {
      summary: 'Get a quote with the link the customer received',
      responses: [
        { status: 200, description: 'The quote', schema: z.object({ quote: z.record(z.string(), z.unknown()) }) },
        { status: 404, description: 'The link does not work', schema: errorSchema },
      ],
    },
  },
}
