import { z } from 'zod'
import { listAccounts } from '../../lib/accounts'
import { periodQuery, statementRoute, VIEW } from '../../lib/routes'
import { taxReport } from '../../lib/tax'

export const metadata = { GET: VIEW }

export const { GET, openApi } = statementRoute('tax', 'Tax report', periodQuery({ by: z.enum(['rate', 'document']).default('rate') }), async ({ ask, settings }, query) => {
  const accounts = await listAccounts(ask.ctx, ask.scope)
  const claims = accounts?.items.find((account) => account.id === settings.accounts.purchaseTax)?.section === 'asset'
  return taxReport(ask, settings, query, claims)
})
