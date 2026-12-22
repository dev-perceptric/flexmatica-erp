import { periodSchema, reportRoute } from '../../lib/report'
import { salesReport } from '../../lib/sales'

export const metadata = { GET: { requireAuth: true, requireFeatures: ['reports.sales.view'] } }

const route = reportRoute('sales', 'Sales by date, customer, product or sales channel', periodSchema('date', 'customer', 'product', 'channel'), salesReport)
export const GET = route.GET
export const openApi = route.openApi
