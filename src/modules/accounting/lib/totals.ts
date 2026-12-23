import type { EntityManager } from '@mikro-orm/postgresql'
import { compareDecimals, decimalToString, negateDecimal } from '@open-mercato/shared/lib/decimal'
import type { Resolver, Scope } from '../../../lib/commandScope'
import type { Opening } from '../types'
import { loadLedger, type Ledger } from './ledger'
import { dayBefore } from './periods'
import { readSettings } from './settings'

const day = (moment: string) => `(${moment} at time zone 'UTC')::date <= ?::date`
const live = (table: string) => `${table}.deleted_at is null and ${table}.metadata->'invoicing'->>'canceledAt' is null`

type Which = 'all' | 'own' | 'foreign'

/** What the documents themselves add up to on a day, in the company currency. `which` keeps documents in one kind of currency. */
export function totalsOn(ctx: Resolver, scope: Scope, { base }: Ledger, upTo: string) {
  const em = ctx.resolve<EntityManager>('em').fork()
  const mine = [scope.tenantId, scope.organizationId]
  const one = async (sql: string, params: unknown[]): Promise<string> => (await em.fork().execute<Array<{ value: string | null }>>(sql, params))[0]?.value ?? '0'
  const only = (currency: string, which: Which) => (which === 'all' ? '' : ` and ${currency} ${which === 'own' ? '=' : '<>'} '${base.code}'`)
  const near = (from: string, to: string, rate: string, at: string) => `(select ${rate} from exchange_rates r where r.tenant_id = ? and r.organization_id = ? and r.from_currency_code = ${from} and r.to_currency_code = ${to}
    and r.is_active and r.deleted_at is null and r.rate > 0 order by abs(extract(epoch from r.date - ${at})) limit 1)`
  const inBase = (amount: string, currency: string, at: string) =>
    `${amount} * coalesce(case when ${currency} = '${base.code}' then 1 end, ${near(currency, `'${base.code}'`, 'r.rate', at)}, ${near(`'${base.code}'`, currency, '1 / r.rate', at)}, 0)`
  const rates = [...mine, ...mine]

  const receivable = (which: Which) => one(
    `select round(coalesce(sum(value), 0), ${base.places})::text as value from (
      select ${inBase('i.grand_total_gross_amount', 'i.currency_code', 'i.created_at')} as value from sales_invoices i where i.tenant_id = ? and i.organization_id = ? and ${live('i')} and ${day('coalesce(i.issue_date, i.created_at)')}${only('i.currency_code', which)}
      union all select -1 * ${inBase('c.grand_total_gross_amount', 'c.currency_code', 'c.created_at')} from sales_credit_memos c where c.tenant_id = ? and c.organization_id = ? and ${live('c')} and ${day('coalesce(c.issue_date, c.created_at)')}${only('c.currency_code', which)}
      union all select -1 * ${inBase('(case when p.captured_amount > 0 then p.captured_amount else p.amount end - p.refunded_amount)', 'p.currency_code', 'p.created_at')} from sales_payments p
        where p.tenant_id = ? and p.organization_id = ? and p.deleted_at is null and lower(coalesce(p.status, '')) not in ('failed', 'canceled', 'cancelled')
          and (p.captured_amount > 0 or lower(coalesce(p.status, '')) not in ('pending', 'authorized')) and ${day('coalesce(p.received_at, p.captured_at, p.created_at)')}${only('p.currency_code', which)}) x`,
    [...rates, ...mine, upTo, ...rates, ...mine, upTo, ...rates, ...mine, upTo],
  )

  const payable = (which: Which) => one(
    `select round(coalesce(sum((b.total - coalesce((select sum(p.amount) from purchasing_payments p where p.bill_id = b.id and p.deleted_at is null and p.paid_on <= ?::date), 0)) * b.exchange_rate), 0), ${base.places})::text as value
     from purchasing_bills b where b.tenant_id = ? and b.organization_id = ? and b.deleted_at is null and b.canceled_at is null and b.billed_on <= ?::date${only('b.currency_code', which)}`,
    [upTo, ...mine, upTo],
  )

  /** Goods that came in and were not billed yet, order by order, at what they cost when they came in. */
  const goodsReceived = () => one(
    `with live_bills as (select id, exchange_rate from purchasing_bills where tenant_id = ? and organization_id = ? and canceled_at is null and deleted_at is null and billed_on <= ?::date),
     lines as (
       select l.id,
         coalesce((select sum(r.quantity) from purchasing_receipt_lines r join purchasing_receipts h on h.id = r.receipt_id and h.canceled_at is null and ${day('h.created_at')} where r.order_line_id = l.id), 0) as came,
         coalesce((select sum(r.quantity * r.unit_cost) from purchasing_receipt_lines r join purchasing_receipts h on h.id = r.receipt_id and h.canceled_at is null and ${day('h.created_at')} where r.order_line_id = l.id), 0) as worth,
         coalesce((select sum(b.quantity) from purchasing_bill_lines b join live_bills h on h.id = b.bill_id where b.order_line_id = l.id), 0) as billed
       from purchasing_order_lines l where l.tenant_id = ? and l.organization_id = ? and l.variant_id is not null)
     select round(coalesce(sum(worth * greatest(came - billed, 0) / nullif(came, 0)), 0), ${base.places})::text as value from lines`,
    [...mine, upTo, upTo, upTo, ...mine],
  )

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
  const totals = totalsOn(ctx, scope, ledger, dayBefore(settings.startDay))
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
    lines: [...line('inventory', inventory, 'debit'), ...line('receivable', receivable, 'debit'), ...line('payable', payable, 'credit'), ...line('goodsReceived', goodsReceived, 'credit')],
  }
}
