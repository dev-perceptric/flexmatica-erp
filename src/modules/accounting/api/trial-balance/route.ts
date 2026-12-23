import { periodQuery, statementRoute, VIEW } from '../../lib/routes'
import { trialBalance } from '../../lib/statements'

export const metadata = { GET: VIEW }

export const { GET, openApi } = statementRoute('trial-balance', 'Trial balance', periodQuery({}), ({ ask }, query) => trialBalance(ask, query))
