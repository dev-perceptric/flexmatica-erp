import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { EntityManager } from '@mikro-orm/postgresql'
import { SalesInvoice } from '@open-mercato/core/modules/sales/data/entities'
import { createRequestContainer } from '@open-mercato/shared/lib/di/container'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { errorSchema } from '../../../../../../lib/http'
import { readInvoice } from '../../../../lib/read'
import { isShareLink, toShared } from '../../../../lib/share'

// Open to anyone with the link that was emailed to the customer. The signature is the permission.
export const metadata = { GET: { requireAuth: false } }

type Params = { params: { id: string; signature: string } | Promise<{ id: string; signature: string }> }

export async function GET(_req: Request, { params }: Params) {
  const { id, signature } = await params
  const { translate } = await resolveTranslations()
  const missing = () => NextResponse.json({ error: translate('invoicing.shared.notFound', 'This link does not work. Please ask the sender for a new one.') }, { status: 404 })
  if (!z.uuid().safeParse(id).success || !isShareLink(id, signature)) return missing()
  const container = await createRequestContainer()
  const invoice = await container.resolve<EntityManager>('em').fork().findOne(SalesInvoice, { id, deletedAt: null })
  if (!invoice) return missing()
  const found = await readInvoice(container, { tenantId: invoice.tenantId, organizationIds: [invoice.organizationId] }, id)
  if (!found) return missing()
  return NextResponse.json(toShared(found), { headers: { 'cache-control': 'private, no-store' } })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'Invoices',
  summary: 'An invoice shared with a customer',
  methods: {
    GET: {
      summary: 'Get an invoice with the link the customer received',
      responses: [
        { status: 200, description: 'The invoice', schema: z.object({ invoice: z.record(z.string(), z.unknown()) }) },
        { status: 404, description: 'The link does not work', schema: errorSchema },
      ],
    },
  },
}
