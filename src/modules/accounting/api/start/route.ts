import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { answer, change, companyOf, documented, readBody } from '../../../../lib/http'
import { startSchema } from '../../data/validators'
import { MANAGE } from '../../lib/routes'

export const metadata = { POST: MANAGE }

export const POST = (req: Request) => answer(req, async (visit) =>
  change(visit, req, { command: 'accounting.start', input: startSchema.parse(await readBody(req)), kind: 'accounting.settings', id: null, operation: 'create', organizationId: companyOf(visit).organizationId }))

export const openApi: OpenApiRouteDoc = {
  tag: 'Accounting',
  summary: 'Turn accounting on',
  methods: { POST: { summary: 'Turn accounting on for the chosen company', requestBody: { contentType: 'application/json', schema: startSchema }, responses: [documented.created, documented.changed, documented.refused] } },
}
