import { NextResponse } from 'next/server'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, documented, idFrom, type RecordRoute } from '../../../../../lib/http'
import { readEntryView } from '../../../lib/entries'
import { openBooks, VIEW } from '../../../lib/routes'

export const metadata = { GET: VIEW }

export const GET = (req: Request, route: RecordRoute) => answer(req, async (visit) => {
  const { scope } = await openBooks(visit)
  const entry = await readEntryView(visit.ctx.container, scope, await idFrom(route))
  if (!entry) throw new CrudHttpError(404, { error: visit.translate('app.errors.notFound', 'This record no longer exists.') })
  return NextResponse.json(entry)
})

export const openApi: OpenApiRouteDoc = {
  tag: 'Accounting',
  summary: 'One journal entry',
  methods: { GET: { summary: 'Get a journal entry with its lines', responses: [documented.one, documented.missing] } },
}
