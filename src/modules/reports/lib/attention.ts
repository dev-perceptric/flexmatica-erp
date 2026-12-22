import type { RbacService } from '@open-mercato/core/modules/auth/services/rbacService'
import { baseCurrencyOf } from '../../../lib/currency'
import { companyOf, type Visit } from '../../../lib/http'
import { listRequests } from '../../approvals/lib/requests'
import type { Attention, AttentionItem } from '../types'
import { daysLate, unpaidBills, unpaidInvoices, type Unpaid } from './money'
import { sum } from './report'
import { lowStock } from './stock'

const BILLS_WITHIN_DAYS = 7
const countOf = (id: AttentionItem['id'], documents: Unpaid[]): AttentionItem => ({ id, count: documents.length, amount: sum(documents.map((document) => document.amount)) })

/** What someone should look at today. A person only gets the parts they may see. */
export async function readAttention(visit: Visit): Promise<Attention> {
  const scope = companyOf(visit)
  const rbac = visit.ctx.container.resolve<RbacService>('rbacService')
  const may = (feature: string) => rbac.userHasAllFeatures(visit.userId, [feature], scope)
  const [currency, money, stock, decide] = await Promise.all([baseCurrencyOf(visit.ctx.container, scope), may('reports.money.view'), may('reports.stock.view'), may('approvals.decide')])
  const parts: Array<Promise<AttentionItem>> = [
    ...(money && currency ? [
      unpaidInvoices(visit, scope, currency).then((invoices) => countOf('overdueInvoices', invoices.filter((invoice) => daysLate(invoice) > 0))),
      unpaidBills(visit, scope, currency).then((bills) => countOf('billsDue', bills.filter((bill) => daysLate(bill) >= -BILLS_WITHIN_DAYS))),
    ] : []),
    ...(stock ? [lowStock(visit, scope).then((products): AttentionItem => ({ id: 'lowStock', count: products.length, amount: null }))] : []),
    ...(decide ? [listRequests({ ...visit, reach: { tenantId: scope.tenantId, organizationIds: [scope.organizationId] } }, { status: 'waiting', page: 1, pageSize: 1, sortField: 'requestedAt', sortDir: 'desc' })
      .then(({ total }): AttentionItem => ({ id: 'approvals', count: total, amount: null }))] : []),
  ]
  return { currency, items: await Promise.all(parts) }
}
