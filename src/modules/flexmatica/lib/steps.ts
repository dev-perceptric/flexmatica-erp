import type { EntityManager } from '@mikro-orm/postgresql'
import type { Resolver } from '../../../lib/commandScope'
import { readSettings as readInvoiceSettings } from '../../invoicing/lib/settings'
import { SETUP_STEPS, type SetupStep, type SetupView } from '../types'
import { readSettings } from './settings'

type Scope = { tenantId: string; organizationId: string }

const inCompany = (table: string, extra = '') => `exists (select 1 from ${table} x where x.tenant_id = p.tenant and x.organization_id = p.company${extra})`
const CHECKS: Record<Exclude<SetupStep, 'company'>, string> = {
  currency: inCompany('currencies', ' and x.is_base and x.is_active and x.deleted_at is null'),
  warehouse: inCompany('wms_warehouses', ' and x.deleted_at is null'),
  location: inCompany('wms_warehouse_locations', ' and x.is_active and x.deleted_at is null'),
  product: inCompany('catalog_products', ' and x.deleted_at is null'),
  stock: inCompany('wms_inventory_movements'),
  customer: inCompany('customer_entities', ' and x.deleted_at is null'),
  team: '(select count(*) from (select 1 from users x where x.tenant_id = p.tenant and x.deleted_at is null limit 2) found) > 1',
  order: `(${inCompany('sales_orders', ' and x.deleted_at is null')} or ${inCompany('sales_quotes', ' and x.deleted_at is null')})`,
}

/** The first steps in a new company. Each one looks at what is there, so nobody has to tick anything. */
export async function readSetup(ctx: Resolver, scope: Scope): Promise<SetupView> {
  const { setupHidden: hidden } = await readSettings(ctx, scope)
  if (hidden) return { hidden, steps: [] }
  const columns = Object.entries(CHECKS).map(([step, sql]) => `${sql} as "${step}"`).join(', ')
  const [invoice, [found]] = await Promise.all([
    readInvoiceSettings(ctx, scope),
    ctx.resolve<EntityManager>('em').fork().execute<Array<Record<Exclude<SetupStep, 'company'>, boolean>>>(
      `select ${columns} from (select ?::uuid as tenant, ?::uuid as company) p`,
      [scope.tenantId, scope.organizationId],
    ),
  ])
  const done = { ...found, company: Boolean(invoice.address) }
  return { hidden, steps: SETUP_STEPS.map((id) => ({ id, done: done[id] })) }
}
