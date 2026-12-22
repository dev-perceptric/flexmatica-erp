import { z } from 'zod'
import { formatSchema, reportRoute } from '../../lib/report'
import { lowStockReport } from '../../lib/stock'

export const metadata = { GET: { requireAuth: true, requireFeatures: ['reports.stock.view'] } }

const route = reportRoute('low-stock', 'Products at or below their reorder point', z.object(formatSchema), lowStockReport)
export const GET = route.GET
export const openApi = route.openApi
