import { z } from 'zod'
import { formatSchema, reportRoute } from '../../lib/report'
import { stockValueReport } from '../../lib/stock'

export const metadata = { GET: { requireAuth: true, requireFeatures: ['reports.profit.view'] } }

const route = reportRoute('stock-value', 'What the stock is worth, by product or warehouse', z.object({ ...formatSchema, by: z.enum(['product', 'warehouse']).default('product') }), stockValueReport)
export const GET = route.GET
export const openApi = route.openApi
