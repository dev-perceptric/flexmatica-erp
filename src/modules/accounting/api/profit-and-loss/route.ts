import { z } from 'zod'
import { periodQuery, statementRoute, VIEW } from '../../lib/routes'
import { COMPARISONS, profitAndLoss } from '../../lib/statements'

export const metadata = { GET: VIEW }

export const { GET, openApi } = statementRoute('profit-and-loss', 'Profit and loss', periodQuery({ compare: z.enum(COMPARISONS).default('none') }), ({ ask }, query) => profitAndLoss(ask, query))
