import { periodSchema, reportRoute } from '../../lib/report'
import { profitReport } from '../../lib/sales'

export const metadata = { GET: { requireAuth: true, requireFeatures: ['reports.profit.view'] } }

const route = reportRoute('profit', 'Profit by date, customer or product', periodSchema('date', 'customer', 'product'), profitReport)
export const GET = route.GET
export const openApi = route.openApi
