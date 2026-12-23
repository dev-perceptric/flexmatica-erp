import { z } from 'zod'
import { flagSchema } from '../../../../lib/http'
import { formatSchema, statementRoute, VIEW } from '../../lib/routes'
import { balanceSheet } from '../../lib/statements'

export const metadata = { GET: VIEW }

const query = z.object({ ...formatSchema, day: z.iso.date(), compare: flagSchema.optional() })

export const { GET, openApi } = statementRoute('balance-sheet', 'Balance sheet', query, ({ ask }, { day, compare }) => balanceSheet(ask, { day, compare: Boolean(compare) }))
