import type { EntityManager } from '@mikro-orm/postgresql'
import { User } from '@open-mercato/core/modules/auth/data/entities'
import { Currency } from '@open-mercato/core/modules/currencies/data/entities'
import { CustomerEntity } from '@open-mercato/core/modules/customers/data/entities'
import { Organization } from '@open-mercato/core/modules/directory/data/entities'
import { SalesOrder } from '@open-mercato/core/modules/sales/data/entities'
import { WarehouseLocation, Warehouse } from '@open-mercato/core/modules/wms/data/entities'
import { isEmailDeliveryConfigured } from '@open-mercato/shared/lib/email/config'
import { findOneWithDecryption, findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import type { Resolver, Scope } from '../../../lib/commandScope'
import { baseCurrencyOf } from '../../../lib/currency'
import { customerNameOf } from '../../../lib/customers'
import { readSettings as readInvoiceSettings } from '../../invoicing/lib/settings'
import { productName } from '../../purchasing/lib/orders'
import type { SetupGuide, SetupProduct, SetupSale } from '../types'
import { hasDefaults } from './defaults'
import { readSettings } from './settings'
import { readSteps } from './steps'

const NEWEST = 20

const emOf = (ctx: Resolver) => ctx.resolve<EntityManager>('em').fork()

async function readPlace(ctx: Resolver, scope: Scope): Promise<SetupGuide['place']> {
  const warehouse = await emOf(ctx).findOne(Warehouse, { ...scope, isActive: true, deletedAt: null }, { orderBy: { isPrimary: 'desc', createdAt: 'asc' } })
  if (!warehouse) return { warehouse: null, shelf: null }
  const shelf = await emOf(ctx).findOne(WarehouseLocation, { ...scope, warehouse: warehouse.id, isActive: true, deletedAt: null, type: { $nin: ['dock', 'staging'] } }, { orderBy: { createdAt: 'asc' } })
  return { warehouse: { id: warehouse.id, name: warehouse.name }, shelf: shelf && { id: shelf.id, code: shelf.code } }
}

type ProductRow = { product_id: string; variant_id: string | null; title: string; name: string | null; sku: string | null; tax_rate: string | null; amount: string | null; currency: string | null; on_hand: string | null }

/** With the everyday price: the one that isn't a sale and isn't for one customer, channel or period. */
async function readProducts(ctx: Resolver, { tenantId, organizationId }: Scope): Promise<SetupProduct[]> {
  const rows = await emOf(ctx).execute<ProductRow[]>(
    `select p.id as product_id, v.id as variant_id, p.title, v.name, coalesce(v.sku, p.sku) as sku, coalesce(v.tax_rate, p.tax_rate)::text as tax_rate,
       price.unit_price_net::text as amount, price.currency_code as currency, b.on_hand::text
     from catalog_products p
     left join catalog_product_variants v on v.product_id = p.id and v.is_active and v.deleted_at is null
     left join lateral (select c.unit_price_net, c.currency_code from catalog_product_variant_prices c
       join catalog_price_kinds k on k.id = c.price_kind_id and not k.is_promotion
       where (c.variant_id = v.id or (c.variant_id is null and c.product_id = p.id)) and c.tenant_id = p.tenant_id and c.organization_id = p.organization_id
         and c.unit_price_net is not null and c.offer_id is null and c.channel_id is null and c.user_id is null and c.user_group_id is null
         and c.customer_id is null and c.customer_group_id is null and c.starts_at is null and c.ends_at is null
       order by (c.variant_id is null), c.min_quantity, c.created_at desc limit 1) price on true
     left join lateral (select sum(b.quantity_on_hand) as on_hand from wms_inventory_balances b
       where b.catalog_variant_id = v.id and b.tenant_id = p.tenant_id and b.organization_id = p.organization_id and b.deleted_at is null) b on true
     where p.tenant_id = ? and p.organization_id = ? and p.is_active and p.deleted_at is null
     order by p.created_at desc, v.created_at limit ${NEWEST}`,
    [tenantId, organizationId],
  )
  return rows.map((row) => ({
    productId: row.product_id,
    variantId: row.variant_id,
    name: productName(row.title, row.name),
    sku: row.sku,
    price: row.amount && row.currency ? { amount: row.amount, currency: row.currency } : null,
    taxRate: row.tax_rate,
    onHand: row.on_hand,
  }))
}

type Progress = { is_shipped: boolean; is_paid: boolean; invoice_id: string | null; invoice_number: string | null }
type Line = { id: string; name: string | null; quantity: string; on_hand: string | null }

async function readSale(ctx: Resolver, scope: Scope, orderId: string): Promise<SetupSale | null> {
  const [order, [progress], lines] = await Promise.all([
    findOneWithDecryption(emOf(ctx), SalesOrder, { id: orderId, ...scope, deletedAt: null }, {}, scope),
    emOf(ctx).execute<Progress[]>(
      `select exists (select 1 from sales_shipments s where s.order_id = o.id and s.deleted_at is null) as is_shipped,
         exists (select 1 from sales_payments s where s.order_id = o.id and s.deleted_at is null) as is_paid,
         i.id as invoice_id, i.invoice_number
       from sales_orders o
       left join lateral (select i.id, i.invoice_number from sales_invoices i where i.order_id = o.id and i.deleted_at is null and coalesce(i.status, '') <> 'canceled' order by i.created_at desc limit 1) i on true
       where o.id = ? and o.tenant_id = ? and o.organization_id = ?`,
      [orderId, scope.tenantId, scope.organizationId],
    ),
    emOf(ctx).execute<Line[]>(
      `select l.id, l.name, l.quantity::text, b.on_hand::text from sales_order_lines l
       left join lateral (select sum(b.quantity_on_hand) as on_hand from wms_inventory_balances b
         where b.catalog_variant_id = l.product_variant_id and b.tenant_id = l.tenant_id and b.organization_id = l.organization_id and b.deleted_at is null) b on true
       where l.order_id = ? and l.tenant_id = ? and l.organization_id = ? and l.deleted_at is null order by l.line_number`,
      [orderId, scope.tenantId, scope.organizationId],
    ),
  ])
  if (!order || !progress) return null
  return {
    orderId: order.id,
    number: order.orderNumber,
    customer: customerNameOf(order.customerSnapshot),
    currency: order.currencyCode,
    total: order.grandTotalGrossAmount,
    due: order.outstandingAmount,
    lines: lines.map(({ on_hand: onHand, ...line }) => ({ ...line, onHand })),
    isShipped: progress.is_shipped,
    invoice: progress.invoice_id && progress.invoice_number ? { id: progress.invoice_id, number: progress.invoice_number } : null,
    isPaid: progress.is_paid,
  }
}

/** Everything the setup page needs, in one answer. */
export async function readGuide(ctx: Resolver, { tenantId, organizationId }: Scope, userId: string): Promise<SetupGuide> {
  const scope = { tenantId, organizationId }
  const [steps, settings, company, organization, base, currencies, anyOrder, place, products, customers, team, isPrepared] = await Promise.all([
    readSteps(ctx, scope),
    readSettings(ctx, scope),
    readInvoiceSettings(ctx, scope),
    emOf(ctx).findOne(Organization, { id: organizationId }),
    baseCurrencyOf(ctx, scope),
    emOf(ctx).find(Currency, { ...scope, isActive: true, deletedAt: null }, { orderBy: { code: 'asc' } }),
    emOf(ctx).findOne(SalesOrder, { ...scope, deletedAt: null }, { fields: ['id'] }),
    readPlace(ctx, scope),
    readProducts(ctx, scope),
    findWithDecryption(emOf(ctx), CustomerEntity, { ...scope, deletedAt: null }, { orderBy: { createdAt: 'desc' }, limit: NEWEST }, scope),
    findWithDecryption(emOf(ctx), User, { tenantId, deletedAt: null, id: { $ne: userId } }, { orderBy: { createdAt: 'desc' }, limit: NEWEST }, { tenantId, organizationId: null }),
    hasDefaults(emOf(ctx), scope),
  ])
  return {
    isPrepared,
    steps,
    scope,
    userId,
    canEmail: isEmailDeliveryConfigured(),
    company: { ...company, companyName: organization?.name ?? '' },
    currencies: { base, isFixed: Boolean(base && anyOrder), items: currencies.map(({ id, code, name }) => ({ id, code, name })) },
    place,
    products,
    customers: customers.map((customer) => ({ id: customer.id, name: customer.displayName })),
    team: team.map((user) => ({ id: user.id, name: user.name || user.email })),
    sale: settings.setupOrderId ? await readSale(ctx, scope, settings.setupOrderId) : null,
  }
}
