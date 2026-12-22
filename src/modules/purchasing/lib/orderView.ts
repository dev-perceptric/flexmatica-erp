import type { EntityManager } from '@mikro-orm/postgresql'
import { Organization } from '@open-mercato/core/modules/directory/data/entities'
import type { RbacService } from '@open-mercato/core/modules/auth/services/rbacService'
import type { Scope } from '../../../lib/commandScope'
import type { Visit } from '../../../lib/http'
import { readSettings } from '../../invoicing/lib/settings'
import type { OrderView } from '../types'
import { readKit } from '../../../lib/documentCommands'
import { listBills } from './bills'
import { orderOrRefuse } from './orders'
import { readReceipts } from './receipts'
import { baseCurrencyOf } from '../../../lib/currency'
import { loadSupplier } from './suppliers'

export async function readOrderView(visit: Visit, scope: Scope, id: string): Promise<OrderView> {
  const { container } = visit.ctx
  const seesBills = await container.resolve<RbacService>('rbacService').userHasAllFeatures(visit.userId, ['purchasing.bills.view'], scope)
  const kit = readKit(visit, scope)
  const order = await orderOrRefuse(kit, id)
  const [baseCurrency, receipts, bills, supplier, settings, company] = await Promise.all([
    baseCurrencyOf(container, scope),
    readReceipts(container, id, scope),
    seesBills ? listBills(container, visit.reach, { orderId: id, page: 1, pageSize: 100, sortField: 'billedOn', sortDir: 'desc' }) : null,
    loadSupplier(readKit(visit, scope), order.supplierId),
    readSettings(container, scope),
    container.resolve<EntityManager>('em').fork().findOne(Organization, { id: scope.organizationId }, { fields: ['id', 'name'] }),
  ])
  return {
    order,
    baseCurrency,
    receipts,
    bills: bills?.items ?? null,
    supplier: {
      contactName: supplier?.contactName ?? null,
      email: supplier?.email ?? null,
      phone: supplier?.phone ?? null,
      address: supplier?.address ?? null,
      taxId: supplier?.taxId ?? null,
    },
    // The name and address printed on invoices are the ones for purchase orders too. The bank details stay out.
    buyer: { businessName: settings.businessName || (company?.name ?? ''), address: settings.address, taxId: settings.taxId },
  }
}
