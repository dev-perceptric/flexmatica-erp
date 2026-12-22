import type { EntityManager } from '@mikro-orm/postgresql'
import { escapeLikePattern } from '@open-mercato/shared/lib/db/escapeLikePattern'
import { findOneWithDecryption, findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import type { Resolver } from '../../../lib/commandScope'
import { customFieldsOf, type Kit } from '../../../lib/documentCommands'
import type { Reach } from '../../../lib/http'
import { PurchasingSupplier } from '../data/entities'
import type { Supplier, SupplierList, SupplierSummary } from '../types'
import { valuesByRecord } from './customValues'
import { baseCurrencyOf } from '../../../lib/currency'
import { iso, readPage } from '../../../lib/lists'

export const SUPPLIER_ENTITY = 'purchasing:purchasing_supplier'

const FIELDS = ['name', 'contactName', 'email', 'phone', 'address', 'taxId', 'paymentDetails', 'notes', 'currencyCode', 'paymentTermsDays', 'isActive'] as const

const viewOf = (supplier: PurchasingSupplier): Omit<Supplier, 'custom'> => ({
  id: supplier.id,
  name: supplier.name,
  contactName: supplier.contactName ?? null,
  email: supplier.email ?? null,
  phone: supplier.phone ?? null,
  address: supplier.address ?? null,
  taxId: supplier.taxId ?? null,
  paymentDetails: supplier.paymentDetails ?? null,
  notes: supplier.notes ?? null,
  currencyCode: supplier.currencyCode ?? null,
  paymentTermsDays: supplier.paymentTermsDays,
  isActive: supplier.isActive,
  updatedAt: iso(supplier.updatedAt),
})

export async function loadSupplier(kit: Kit, id: string): Promise<Supplier | null> {
  const supplier = await findOneWithDecryption(kit.em, PurchasingSupplier, { id, ...kit.scope, deletedAt: null }, {}, kit.scope)
  return supplier ? { ...viewOf(supplier), custom: await customFieldsOf(kit, SUPPLIER_ENTITY, id) } : null
}

/** Puts a supplier in the database exactly as given, or takes it away. Undo uses this too. */
export async function restoreSupplier({ em, scope }: Kit, id: string, supplier: Omit<Supplier, 'id' | 'custom' | 'updatedAt'> | null): Promise<void> {
  const saved = await em.findOne(PurchasingSupplier, { id, ...scope })
  if (!supplier) {
    if (saved) saved.deletedAt = new Date()
    return
  }
  const values = { ...Object.fromEntries(FIELDS.map((field) => [field, supplier[field]])) as Pick<Supplier, (typeof FIELDS)[number]>, deletedAt: null }
  if (saved) em.assign(saved, { ...values, updatedAt: new Date() })
  else em.persist(em.create(PurchasingSupplier, { id, ...scope, ...values, createdAt: new Date(), updatedAt: new Date() }))
}

export const SUPPLIER_SORT = { name: 'lower(x.name)', openOrders: 'x.open_orders', owed: 'x.owed', createdAt: 'x.created_at' } as const

export type SupplierQuery = {
  page: number
  pageSize: number
  search?: string
  active?: boolean
  sortField: keyof typeof SUPPLIER_SORT
  sortDir: 'asc' | 'desc'
}

type SupplierRow = { id: string; organization_id: string; open_orders: string; owed_text: string }

export async function listSuppliers(ctx: Resolver, reach: Reach, query: SupplierQuery): Promise<SupplierList> {
  const where: Array<[string, ...unknown[]]> = []
  if (query.active !== undefined) where.push(['x.is_active = ?', query.active])
  if (query.search) where.push(['x.name ilike ?', `%${escapeLikePattern(query.search)}%`])
  const page = await readPage<SupplierRow>(ctx, reach, {
    from: `select s.*, d.owed, coalesce(d.owed, 0)::text as owed_text,
        (select count(*) from purchasing_orders o where o.supplier_id = s.id and o.status = 'ordered' and o.deleted_at is null)::text as open_orders
      from purchasing_suppliers s
      left join lateral (select round(sum((b.total - b.paid) * b.exchange_rate), 2) as owed from purchasing_bills b
        where b.supplier_id = s.id and b.canceled_at is null and b.deleted_at is null) d on true
      where s.deleted_at is null`,
    where,
    orderBy: `${SUPPLIER_SORT[query.sortField]} ${query.sortDir === 'asc' ? 'asc nulls first' : 'desc nulls last'}, x.id`,
    page: query.page,
    pageSize: query.pageSize,
  })
  const ids = page.items.map((row) => row.id)
  const companies = [...new Set(page.items.map((row) => row.organization_id))]
  const [suppliers, custom, currencies] = await Promise.all([
    ids.length ? findWithDecryption(ctx.resolve<EntityManager>('em').fork(), PurchasingSupplier, { id: { $in: ids }, tenantId: reach.tenantId }, {}, { tenantId: reach.tenantId, organizationId: null }) : [],
    valuesByRecord(ctx, reach.tenantId, SUPPLIER_ENTITY, page.items),
    Promise.all(companies.map((organizationId) => baseCurrencyOf(ctx, { tenantId: reach.tenantId, organizationId }))),
  ])
  return {
    ...page,
    baseCurrency: new Set(currencies).size === 1 ? currencies[0] : null,
    items: page.items.flatMap((row): SupplierSummary[] => {
      const supplier = suppliers.find((entry) => entry.id === row.id)
      if (!supplier) return []
      const { address: _address, taxId: _taxId, paymentDetails: _paymentDetails, notes: _notes, ...rest } = viewOf(supplier)
      return [{ ...rest, openOrders: Number(row.open_orders), owed: row.owed_text, custom: custom.get(row.id) ?? {} }]
    }),
  }
}
