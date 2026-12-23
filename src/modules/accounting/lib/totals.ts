import type { EntityManager } from '@mikro-orm/postgresql'
import { compareDecimals, decimalToString, negateDecimal } from '@open-mercato/shared/lib/decimal'
import type { Resolver, Scope } from '../../../lib/commandScope'
import type { Opening } from '../types'
import { loadLedger, type Ledger } from './ledger'
import { dayBefore } from './periods'
import { readSettings } from './settings'

const dayOf = (moment: string) => `(${moment} at time zone 'UTC')::date`
const day = (moment: string) => `${dayOf(moment)} <= ?::date`
const live = (table: string) => `${table}.deleted_at is null and ${table}.metadata->'invoicing'->>'canceledAt' is null`

type Which = 'all' | 'own' | 'foreign'

/** An amount in the company currency, and in the currency of the documents. The last one says something only for a single order or bill. */
export type Owed = { amount: string; foreign: string }

/** What the documents themselves add up to on a day, in the company currency. `which` keeps documents in one kind of currency. */
export function totalsOn(em: EntityManager, scope: Scope, { base }: Ledger, upTo: string) {
  const mine = [scope.tenantId, scope.organizationId]
  const one = async (sql: string, params: unknown[]): Promise<string> => (await em.fork().execute<Array<{ value: string | null }>>(sql, params))[0]?.value ?? '0'
  const only = (currency: string, which: Which) => (which === 'all' ? '' : ` and ${currency} ${which === 'own' ? '=' : '<>'} '${base.code}'`)
  // The same choice of rate as for the entries: the last one until that day, and else the first one after it.
  const near = (from: string, to: string, rate: string, at: string) => `(select ${rate} from exchange_rates r where r.tenant_id = ? and r.organization_id = ? and r.from_currency_code = ${from} and r.to_currency_code = ${to}
    and r.is_active and r.deleted_at is null and r.rate > 0 order by r.date >= (${at} + 1), abs(extract(epoch from r.date - (${at} + 1))) limit 1)`
  const inBase = (amount: string, currency: string, at: string) =>
    `${amount} * coalesce(case when ${currency} = '${base.code}' then 1 end, ${near(currency, `'${base.code}'`, 'r.rate', at)}, ${near(`'${base.code}'`, currency, '1 / r.rate', at)}, 0)`
  const rates = [...mine, ...mine]

  /** Money paid back until that day. The parts are known once the books looked at the payment. */
  const paidBack = `coalesce((select (select coalesce(sum((part->>'amount')::numeric), 0) from jsonb_array_elements(coalesce(x.basis->'parts', '[]'::jsonb)) part where (part->>'day')::date <= ?::date)
    from accounting_postings x where x.tenant_id = p.tenant_id and x.organization_id = p.organization_id and x.kind = 'refund' and x.source_id = p.id), case when ${day('p.updated_at')} then p.refunded_amount else 0 end)`

  const owed = async (sql: string, params: unknown[]): Promise<Owed> => {
    const [row] = await em.fork().execute<Owed[]>(`select round(coalesce(sum(value), 0), ${base.places})::text as amount, coalesce(sum("foreign"), 0)::text as "foreign" from (${sql}) x`, params)
    return row
  }

  /** What customers owe, all together or for one order. */
  const receivable = (which: Which, orderId?: string) => {
    const document = (table: string, alias: string, sign: 1 | -1) => {
      const at = dayOf(`coalesce(${alias}.issue_date, ${alias}.created_at)`)
      return `select ${sign} * ${inBase(`${alias}.grand_total_gross_amount`, `${alias}.currency_code`, at)} as value, ${sign} * ${alias}.grand_total_gross_amount as "foreign" from ${table} ${alias}
        where ${alias}.tenant_id = ? and ${alias}.organization_id = ? and ${live(alias)} and ${at} <= ?::date${only(`${alias}.currency_code`, which)}${orderId ? ` and coalesce(${alias}.order_id, (${alias}.metadata->'invoicing'->>'orderId')::uuid) = ?` : ''}`
    }
    const paidOn = dayOf('coalesce(p.received_at, p.captured_at, p.created_at)')
    const paid = `(case when p.captured_amount > 0 then p.captured_amount else p.amount end - ${paidBack})`
    const extra = orderId ? [orderId] : []
    return owed(
      `${document('sales_invoices', 'i', 1)}
      union all ${document('sales_credit_memos', 'c', -1)}
      union all select ${inBase('-1 * y.paid', 'y.currency_code', 'y.day')}, -1 * y.paid from (
        select ${paid} as paid, p.currency_code, ${paidOn} as day from sales_payments p
        where p.tenant_id = ? and p.organization_id = ? and p.deleted_at is null and lower(coalesce(p.status, '')) not in ('failed', 'canceled', 'cancelled')
          and (p.captured_amount > 0 or lower(coalesce(p.status, '')) not in ('pending', 'authorized')) and ${paidOn} <= ?::date${only('p.currency_code', which)}${orderId ? ' and p.order_id = ?' : ''}) y`,
      [...rates, ...mine, upTo, ...extra, ...rates, ...mine, upTo, ...extra, ...rates, upTo, upTo, ...mine, upTo, ...extra],
    )
  }

  /** What suppliers get, all together or for one bill. */
  const payable = (which: Which, billId?: string) => owed(
    `select y.open * y.exchange_rate as value, y.open as "foreign" from (
       select b.total - coalesce((select sum(p.amount) from purchasing_payments p where p.bill_id = b.id and p.deleted_at is null and p.paid_on <= ?::date), 0) as open, b.exchange_rate
       from purchasing_bills b where b.tenant_id = ? and b.organization_id = ? and b.deleted_at is null and b.canceled_at is null and b.billed_on <= ?::date${only('b.currency_code', which)}${billId ? ' and b.id = ?' : ''}) y`,
    [upTo, ...mine, upTo, ...(billId ? [billId] : [])],
  )

  /**
   * Goods that came in and were not billed yet, less what was billed and did not come in yet. An order counts until
   * everything on it came in and was billed, just like its entries do.
   */
  const goodsReceived = (orderId?: string) => {
    const same = orderId ? ' and h.order_id = ?' : ''
    const params = [...mine, upTo, ...(orderId ? [orderId] : [])]
    return one(
      `with came as (
         select h.order_id, l.order_line_id, sum(l.quantity) as quantity, sum(l.quantity * l.unit_cost) as value from purchasing_receipts h join purchasing_receipt_lines l on l.receipt_id = h.id
         where h.tenant_id = ? and h.organization_id = ? and h.canceled_at is null and ${day('h.created_at')}${same} group by 1, 2),
       billed as (
         select h.order_id, l.order_line_id, l.kind, sum(l.quantity) as quantity, sum(l.quantity * l.unit_cost * h.exchange_rate) as value
         from purchasing_bills h join purchasing_bill_lines l on l.bill_id = h.id left join purchasing_order_lines o on o.id = l.order_line_id
         where h.tenant_id = ? and h.organization_id = ? and h.canceled_at is null and h.deleted_at is null and h.billed_on <= ?::date${same} and h.order_id is not null
           and (o.variant_id is not null or (l.kind = 'shipping' and exists (select 1 from purchasing_order_lines g where g.order_id = h.order_id and g.variant_id is not null))) group by 1, 2, 3),
       goods as (
         select coalesce(c.order_id, b.order_id) as order_id, bool_or(coalesce(c.quantity, 0) <> coalesce(b.quantity, 0)) as is_open, sum(coalesce(c.value, 0) - coalesce(b.value, 0)) as value
         from came c full join (select * from billed where kind <> 'shipping') b on b.order_line_id = c.order_line_id group by 1),
       shipping as (select order_id, sum(value) as value from billed where kind = 'shipping' group by 1),
       orders as (
         select order_id, round(coalesce(g.value, 0) - coalesce(s.value, 0), ${base.places}) as value, coalesce(g.is_open, false) as is_open, s.order_id is not null as has_shipping
         from goods g full join shipping s using (order_id))
       select coalesce(sum(x.value), 0)::text as value from orders x join purchasing_orders o on o.id = x.order_id where x.is_open or (o.shipping <> 0 and not x.has_shipping)`,
      [...params, ...params],
    )
  }

  const inventory = () => one(
    `select round(coalesce(sum(s.quantity * coalesce(c.average, 0)), 0), ${base.places})::text as value from (
       select variant_id, sum(quantity) as quantity from (
         select b.catalog_variant_id as variant_id, b.quantity_on_hand as quantity from wms_inventory_balances b where b.tenant_id = ? and b.organization_id = ? and b.deleted_at is null
         union all
         select m.catalog_variant_id, -m.quantity from wms_inventory_movements m where m.tenant_id = ? and m.organization_id = ? and m.deleted_at is null and not ${day('m.performed_at')}
           and (m.type in ('receipt', 'adjust', 'cycle_count') or m.metadata->>'source' = 'stock_shipping')
       ) x group by 1) s
     left join lateral (select e.average_after as average from purchasing_cost_entries e where e.variant_id = s.variant_id and e.tenant_id = ? and e.organization_id = ? and e.voided_at is null
       order by ${day('e.created_at')} desc, case when ${day('e.created_at')} then -extract(epoch from e.created_at) else extract(epoch from e.created_at) end limit 1) c on true`,
    [...mine, ...mine, upTo, ...mine, upTo, upTo],
  )
  return { receivable, payable, goodsReceived, inventory }
}

export async function hasOpening(em: EntityManager, { tenantId, organizationId }: Scope): Promise<boolean> {
  const [{ found }] = await em.execute<Array<{ found: boolean }>>(
    `select exists (select 1 from journal_entries e where e.tenant_id = ? and e.organization_id = ? and e.type = 'OPENING'
       and not exists (select 1 from journal_entries r where r.type = 'REVERSAL' and r.reference_type = 'journal_entry' and r.reference_id = e.id)) as found`,
    [tenantId, organizationId],
  )
  return found
}

/**
 * What the books should start with, worked out from the documents of before the first day. The bank balance is not
 * known here, so people add that themselves.
 */
export async function suggestOpening(ctx: Resolver, scope: Scope): Promise<Opening | null> {
  const em = ctx.resolve<EntityManager>('em').fork()
  const [ledger, settings] = await Promise.all([loadLedger(em.fork(), scope), readSettings(ctx, scope)])
  if (!ledger || !settings) return null
  const totals = totalsOn(em, scope, ledger, dayBefore(settings.startDay))
  const [receivable, payable, goodsReceived, inventory, exists] = await Promise.all([totals.receivable('all'), totals.payable('all'), totals.goodsReceived(), totals.inventory(), hasOpening(em.fork(), scope)])
  const line = (role: 'receivable' | 'payable' | 'goodsReceived' | 'inventory', value: string, usual: 'debit' | 'credit') => {
    const sign = compareDecimals(value, '0')
    if (!sign) return []
    const size = sign > 0 ? value : decimalToString(negateDecimal(value))
    return [{ accountId: settings.accounts[role], side: (sign > 0) === (usual === 'debit') ? 'debit' as const : 'credit' as const, amount: size }]
  }
  return {
    day: settings.startDay,
    exists,
    bankId: settings.accounts.bank,
    balanceId: settings.accounts.openingBalances,
    lines: [...line('inventory', inventory, 'debit'), ...line('receivable', receivable.amount, 'debit'), ...line('payable', payable.amount, 'credit'), ...line('goodsReceived', goodsReceived, 'credit')],
  }
}
