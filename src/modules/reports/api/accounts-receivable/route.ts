import { z } from 'zod'
import { receivablesReport } from '../../lib/money'
import { formatSchema, reportRoute } from '../../lib/report'

export const metadata = { GET: { requireAuth: true, requireFeatures: ['reports.money.view'] } }

const route = reportRoute('accounts-receivable', 'Unpaid invoices by customer or invoice', z.object({ ...formatSchema, by: z.enum(['party', 'document']).default('party') }), receivablesReport)
export const GET = route.GET
export const openApi = route.openApi
