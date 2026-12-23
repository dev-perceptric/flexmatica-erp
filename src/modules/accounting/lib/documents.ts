import type { EntityManager } from '@mikro-orm/postgresql'
import type { Scope } from '../../../lib/commandScope'
import type { PostingKind } from '../types'

/** A document as the books see it. The version changes whenever the entry may have to change. */
export type Pending = { kind: PostingKind; id: string; version: string; day: string; group_id: string | null; posted: boolean }

const MINE = (table: string) => `${table}.tenant_id = :tenant and ${table}.organization_id = :company`
const dayOf = (moment: string) => `(${moment} at time zone 'UTC')::date`
/** Only what moved since the books started. What moved before that is in the opening balances. */
const stock = (kind: PostingKind, key: 'shipmentId' | 'returnId', table: string) => `
  select '${kind}', s.document, s.version, s.day, (select o.order_id from ${table} o where o.id = s.document)
  from (
    select (m.metadata->>'${key}')::uuid as document, count(*) || ':' || max(m.updated_at) as version, min(${dayOf('m.performed_at')}) as day
    from wms_inventory_movements m where ${MINE('m')} and m.metadata->>'source' = 'stock_shipping' and m.metadata->>'${key}' is not null
      and m.performed_at >= (:start::timestamp at time zone 'UTC') group by 1
  ) s`
/** Entries about a whole order or bill follow the entries of its documents. */
const follows = (kind: PostingKind, key: string, kinds: PostingKind[], extra = '') => `
  select '${kind}', ${key}, count(*) || ':' || max(p.updated_at), max(p.day), null::uuid
  from accounting_postings p where ${MINE('p')} and p.kind in (${kinds.map((name) => `'${name}'`).join(', ')}) and ${key} is not null and p.day is not null${extra} group by ${key}`
const foreign = ' and p.currency_code <> :base'

/** What a cost someone set by hand did to the value of the stock. Goods of a delivery that was canceled later don't count. */
export const COST_CHANGE = `round(greatest(e.stock_before - coalesce((select sum(v.quantity) from purchasing_cost_entries v
      where v.variant_id = e.variant_id and v.organization_id = e.organization_id and v.voided_at > e.created_at and v.created_at < e.created_at), 0), 0) * (e.average_after - (
      select b.average_after from purchasing_cost_entries b where b.variant_id = e.variant_id and b.organization_id = e.organization_id and b.voided_at is null and b.created_at < e.created_at
      order by b.created_at desc, b.id desc limit 1)), 6)`

/**
 * Everything that can have an entry. Canceled and deleted documents are in it too, because their entry has to go.
 * Payments follow the same rules as the payments page: a failed one, or one nobody captured, moved no money.
 */
export const DOCUMENTS = `
  select 'invoice' as kind, i.id, i.updated_at || ':' || coalesce(i.deleted_at::text, '') as version, ${dayOf('coalesce(i.issue_date, i.created_at)')} as day,
    coalesce(i.order_id, (i.metadata->'invoicing'->>'orderId')::uuid) as group_id
  from sales_invoices i where ${MINE('i')}
  union all
  select 'credit_note', c.id, c.updated_at || ':' || coalesce(c.deleted_at::text, ''), ${dayOf('coalesce(c.issue_date, c.created_at)')},
    coalesce(c.order_id, (c.metadata->'invoicing'->>'orderId')::uuid)
  from sales_credit_memos c where ${MINE('c')}
  union all
  select 'payment_in', p.id, p.updated_at || ':' || coalesce(p.deleted_at::text, ''), ${dayOf('coalesce(p.received_at, p.captured_at, p.created_at)')}, p.order_id
  from sales_payments p where ${MINE('p')}
  union all
  select 'refund', p.id, concat_ws(':', p.refunded_amount, p.currency_code, p.status, p.payment_method_id, p.deleted_at), ${dayOf('p.updated_at')}, p.order_id
  from sales_payments p where ${MINE('p')}
    and (p.refunded_amount <> 0 or exists (select 1 from accounting_postings x where x.organization_id = p.organization_id and x.kind = 'refund' and x.source_id = p.id))
  union all
  select 'receipt', r.id, r.updated_at || ':' || coalesce(r.canceled_at::text, ''), ${dayOf('r.created_at')}, r.order_id
  from purchasing_receipts r where ${MINE('r')}
  union all
  select 'bill', b.id, b.updated_at || ':' || coalesce(b.deleted_at::text, b.canceled_at::text, ''), b.billed_on, b.order_id
  from purchasing_bills b where ${MINE('b')}
  union all
  select 'payment_out', p.id, p.updated_at || ':' || coalesce(p.deleted_at::text, b.deleted_at::text, ''), p.paid_on, p.bill_id
  from purchasing_payments p join purchasing_bills b on b.id = p.bill_id where ${MINE('p')}
  union all ${stock('shipment', 'shipmentId', 'sales_shipments')}
  union all ${stock('return', 'returnId', 'sales_returns')}
  union all
  select 'stock', m.id, m.updated_at::text, ${dayOf('m.performed_at')}, null
  from wms_inventory_movements m where ${MINE('m')} and m.type in ('receipt', 'adjust', 'cycle_count') and coalesce(m.metadata->>'source', '') not in ('stock_shipping', 'purchasing')
  union all
  select 'cost_change', e.id, coalesce(${COST_CHANGE}::text, ''), ${dayOf('e.created_at')}, null
  from purchasing_cost_entries e where ${MINE('e')} and e.kind = 'set' and e.stock_before <> 0
  union all ${follows('purchase_difference', 'p.group_id', ['bill', 'receipt'])}
  union all ${follows('customer_exchange', 'p.group_id', ['invoice', 'credit_note', 'payment_in', 'refund'], foreign)}
  union all ${follows('supplier_exchange', `(case when p.kind = 'bill' then p.source_id else p.group_id end)`, ['bill', 'payment_out'], foreign)}`

/** Puts named values in a query, because the same company is in it many times. */
export function named(sql: string, values: Record<string, unknown>): [string, unknown[]] {
  const params: unknown[] = []
  const text = sql.replace(/(?<!:):([a-z_]+)\b/gi, (_match, name: string) => {
    if (!(name in values)) throw new Error(`[internal] no value for :${name}`)
    params.push(values[name])
    return '?'
  })
  return [text, params]
}

const LAST = `('purchase_difference', 'customer_exchange', 'supplier_exchange')`
/** Money paid back before the start is noted too, so a later refund of the same payment counts only for the rest. */
const OPEN = `from (${DOCUMENTS}) d
  left join accounting_postings p on p.tenant_id = :tenant and p.organization_id = :company and p.kind = d.kind and p.source_id = d.id
  where case when p.id is null then d.day >= :start::date or d.kind = 'refund' else p.version <> d.version or (p.status = 'problem' and p.checked_at < :retry::timestamptz) end`

type Ask = { scope: Scope; base: string; start: string; retryBefore: Date }
const valuesOf = ({ scope, base, start, retryBefore }: Ask) => ({ tenant: scope.tenantId, company: scope.organizationId, base, start, retry: retryBefore.toISOString() })

/** Documents whose entry may be out of date, oldest first. Whole orders come after their documents. */
export function readPending(em: EntityManager, ask: Ask, limit: number): Promise<Pending[]> {
  return em.execute<Pending[]>(...named(
    `select d.kind, d.id, d.version, to_char(d.day, 'YYYY-MM-DD') as day, d.group_id, p.id is not null as posted ${OPEN} order by d.kind in ${LAST}, d.day, d.kind, d.id limit ${limit}`,
    valuesOf(ask),
  ))
}

export async function countPending(em: EntityManager, ask: Ask): Promise<number> {
  const [row] = await em.execute<Array<{ count: string }>>(...named(`select count(*) as count ${OPEN}`, valuesOf(ask)))
  return Number(row.count)
}

export const GONE = 'gone'

/** Entries whose document is not in the database anymore. */
export function readOrphans(em: EntityManager, ask: Ask): Promise<Array<{ kind: PostingKind; id: string; day: string }>> {
  return em.execute(...named(
    `select p.kind, p.source_id as id, to_char(p.day, 'YYYY-MM-DD') as day from accounting_postings p
     where ${MINE('p')} and p.entry_id is not null and p.version <> '${GONE}' and not exists (select 1 from (${DOCUMENTS}) d where d.kind = p.kind and d.id = p.source_id) limit 200`,
    valuesOf(ask),
  ))
}
