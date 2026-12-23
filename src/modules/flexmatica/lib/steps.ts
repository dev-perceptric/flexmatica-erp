import type { EntityManager } from '@mikro-orm/postgresql'
import type { Resolver } from '../../../lib/commandScope'
import { readSettings as readInvoiceSettings } from '../../invoicing/lib/settings'
import { SETUP_STEPS, type SetupStep, type SetupView } from '../types'
import { readSettings } from './settings'

type Scope = { tenantId: string; organizationId: string }

const inCompany = (table: string, extra = '') => `exists (select 1 from ${table} x where x.tenant_id = p.tenant and x.organization_id = p.company${extra})`
const CHECKS: Record<SetupStep, string> = {
  company: inCompany('currencies', ' and x.is_base and x.is_active and x.deleted_at is null'),
  place: inCompany('wms_warehouse_locations', ' and x.is_active and x.deleted_at is null and exists (select 1 from wms_warehouses w where w.id = x.warehouse_id and w.is_active and w.deleted_at is null)'),
  product: `(${inCompany('catalog_products', ' and x.deleted_at is null')} and ${inCompany('wms_inventory_movements')})`,
  customer: inCompany('customer_entities', ' and x.deleted_at is null'),
  team: '(select count(*) from (select 1 from users x where x.tenant_id = p.tenant and x.deleted_at is null limit 2) found) > 1',
  sale: `(${['sales_orders', 'sales_invoices', 'sales_payments'].map((table) => inCompany(table, ' and x.deleted_at is null')).join(' and ')})`,
}

/** The first steps in a new company. Each one looks at what is there, so nobody has to tick anything. */
export async function readSteps(ctx: Resolver, scope: Scope): Promise<SetupView['steps']> {
  const columns = Object.entries(CHECKS).map(([step, sql]) => `${sql} as "${step}"`).join(', ')
  const [invoice, [found]] = await Promise.all([
    readInvoiceSettings(ctx, scope),
    ctx.resolve<EntityManager>('em').fork().execute<Array<Record<SetupStep, boolean>>>(
      `select ${columns} from (select ?::uuid as tenant, ?::uuid as company) p`,
      [scope.tenantId, scope.organizationId],
    ),
  ])
  const done = { ...found, company: found.company && Boolean(invoice.address) }
  return SETUP_STEPS.map((id) => ({ id, done: done[id] }))
}

/** For the home page. Nothing is looked up once someone hid the steps. */
export async function readSetup(ctx: Resolver, scope: Scope): Promise<SetupView> {
  const { setupHidden: hidden } = await readSettings(ctx, scope)
  return { hidden, steps: hidden ? [] : await readSteps(ctx, scope) }
}
