import { z } from 'zod'
import { payablesReport } from '../../lib/money'
import { formatSchema, reportRoute } from '../../lib/report'

export const metadata = { GET: { requireAuth: true, requireFeatures: ['reports.money.view'] } }

const route = reportRoute('accounts-payable', 'Unpaid bills by supplier or bill', z.object({ ...formatSchema, by: z.enum(['party', 'document']).default('party') }), payablesReport)
export const GET = route.GET
export const openApi = route.openApi
