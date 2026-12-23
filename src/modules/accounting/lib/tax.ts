import type { EntityManager } from '@mikro-orm/postgresql'
import { decimalToString, isZeroDecimal, negateDecimal, sumDecimals } from '@open-mercato/shared/lib/decimal'
import { minus, placesOf } from '../../../lib/amounts'
import { SECTIONS, type PostingKind, type Settings, type Statement, type StatementRow } from '../types'
import { JURISDICTION } from './chart'
import { pageOf } from './entries'
import { BANK_REFERENCE } from './ledger'
import type { Ask } from './statements'

type Side = 'sales' | 'purchases'
type Row = { kind: PostingKind; id: string; day: string; number: string | null; rate: string | null; net: string; tax: string }

const sum = (values: string[]): string => decimalToString(sumDecimals(values))
const negate = (value: string): string => (isZeroDecimal(value) ? '0' : decimalToString(negateDecimal(value)))

/**
 * Every document whose entry counts in the period, split by tax rate. A row without a rate is what the lines of the
 * document don't explain: shipping, discounts on the whole order, and cents from rounding.
 */
async function documents({ ctx, scope, currency }: Ask, from: string, to: string): Promise<Row[]> {
  const places = placesOf(currency)
  const sales = (kind: 'invoice' | 'credit_note', table: string, lines: string, key: string, sign: 1 | -1) => `
    select p.kind, p.source_id as id, e.operation_date as day, e.document_number as number, x.rate, ${sign} * x.net * coalesce((p.basis->>'rate')::numeric, 1) as net, ${sign} * x.tax * coalesce((p.basis->>'rate')::numeric, 1) as tax
    from accounting_postings p join journal_entries e on e.id = p.entry_id join ${table} d on d.id = p.source_id
    join lateral (
      select l.tax_rate as rate, sum(l.total_net_amount) as net, sum(l.total_gross_amount - l.total_net_amount) as tax from ${lines} l where l.${key} = d.id group by l.tax_rate
      union all
      select null, d.grand_total_net_amount - coalesce(sum(l.total_net_amount), 0), d.grand_total_gross_amount - d.grand_total_net_amount - coalesce(sum(l.total_gross_amount - l.total_net_amount), 0) from ${lines} l where l.${key} = d.id
    ) x on true
    where p.kind = '${kind}' and p.tenant_id = ? and p.organization_id = ? and e.operation_date between ?::date and ?::date`
  const rows = await ctx.resolve<EntityManager>('em').fork().execute<Row[]>(
    `select kind, id, to_char(day, 'YYYY-MM-DD') as day, number, trim_scale(rate)::text as rate, round(net, ${places})::text as net, round(tax, ${places})::text as tax from (
      ${sales('invoice', 'sales_invoices', 'sales_invoice_lines', 'invoice_id', 1)}
      union all ${sales('credit_note', 'sales_credit_memos', 'sales_credit_memo_lines', 'credit_memo_id', -1)}
      union all
      select p.kind, p.source_id, e.operation_date, e.document_number, x.rate, x.net * coalesce((p.basis->>'rate')::numeric, 1), x.tax * coalesce((p.basis->>'rate')::numeric, 1)
      from accounting_postings p join journal_entries e on e.id = p.entry_id join purchasing_bills d on d.id = p.source_id
      join lateral (
        select l.tax_rate as rate, sum(l.quantity * l.unit_cost) as net, sum(l.quantity * l.unit_cost * l.tax_rate / 100) as tax from purchasing_bill_lines l where l.bill_id = d.id group by l.tax_rate
        union all
        select null, d.total - d.tax - coalesce(sum(l.quantity * l.unit_cost), 0), d.tax - coalesce(sum(l.quantity * l.unit_cost * l.tax_rate / 100), 0) from purchasing_bill_lines l where l.bill_id = d.id
      ) x on true
      where p.kind = 'bill' and p.tenant_id = ? and p.organization_id = ? and e.operation_date between ?::date and ?::date
    ) r order by day, number, rate nulls last`,
    [1, 2, 3].flatMap(() => [scope.tenantId, scope.organizationId, from, to]),
  )
  return rows.filter((row) => !isZeroDecimal(row.net) || !isZeroDecimal(row.tax))
}

/**
 * What the tax accounts say about the period. Positive is tax to pay for sales, and tax to get back for purchases.
 * Settling the tax itself doesn't count: an entry by hand or from the bank that only moves tax to the bank or to another debt.
 */
async function inBooks({ ctx, scope }: Ask, settings: Settings, from: string, to: string): Promise<Record<Side, string>> {
  const rows = await ctx.resolve<EntityManager>('em').fork().execute<Array<{ account_id: string; amount: string }>>(
    `select l.account_id, sum(l.debit - l.credit)::text as amount from journal_entry_lines l join journal_entries e on e.id = l.journal_entry_id
     left join journal_entries o on e.type = 'REVERSAL' and e.reference_type = 'journal_entry' and o.id = e.reference_id
     where e.tenant_id = ? and e.organization_id = ? and l.organization_id = e.organization_id and coalesce(o.type, e.type) <> 'OPENING' and l.account_id in (?, ?) and e.operation_date between ?::date and ?::date
       and ((case when o.id is null then e.reference_type else o.reference_type end) like 'accounting.%' and (case when o.id is null then e.reference_type else o.reference_type end) <> '${BANK_REFERENCE}'
         or exists (select 1 from journal_entry_lines x join ledger_accounts a on a.id = x.account_id join ledger_account_types t on t.id = a.account_type_id left join ledger_account_groups g on g.id = t.account_group_id and g.jurisdiction = '${JURISDICTION}'
           where x.journal_entry_id = e.id and x.account_id not in (?, ?) and t.number <> '100' and coalesce(g.code, '') <> '${SECTIONS.liability}'))
     group by 1`,
    [scope.tenantId, scope.organizationId, settings.accounts.salesTax, settings.accounts.purchaseTax, from, to, settings.accounts.salesTax, settings.accounts.purchaseTax],
  )
  const on = (id: string) => rows.find((row) => row.account_id === id)?.amount ?? '0'
  return { sales: negate(on(settings.accounts.salesTax)), purchases: on(settings.accounts.purchaseTax) }
}

export async function taxReport(ask: Ask, settings: Settings, { from, to, by }: { from: string; to: string; by: 'rate' | 'document' }, claims: boolean): Promise<Statement> {
  const { translate } = ask
  const [rows, books] = await Promise.all([documents(ask, from, to), inBooks(ask, settings, from, to)])
  const names: Record<string, string> = {
    invoice: translate('accounting.kinds.invoice', 'Invoice'),
    credit_note: translate('accounting.kinds.credit_note', 'Credit note'),
    bill: translate('accounting.kinds.bill', 'Supplier bill'),
  }
  const totalOf = (list: Row[]) => [sum(list.map((row) => row.net)), sum(list.map((row) => row.tax))]

  const byRate = (side: Side, list: Row[]): StatementRow[] => {
    const rates = [...new Set(list.map((row) => row.rate))].sort((left, right) => (left === null ? 1 : right === null ? -1 : Number(left) - Number(right)))
    return rates.map((rate) => ({
      id: `${side}:${rate ?? 'other'}`,
      label: rate === null ? translate('accounting.tax.other', 'Shipping, discounts and rounding') : translate('accounting.tax.rate', '{rate}% tax', { rate }),
      look: 'line',
      values: totalOf(list.filter((row) => row.rate === rate)),
    }))
  }
  const byDocument = (list: Row[]): StatementRow[] => [...new Set(list.map((row) => row.id))].map((id) => {
    const own = list.filter((row) => row.id === id)
    const [{ kind, number, day }] = own
    return { id, label: `${names[kind]} ${number ?? ''}`.trim(), look: 'line', day, href: pageOf(kind, id, null) ?? undefined, values: totalOf(own) }
  })

  const side = (name: Side, list: Row[], title: string, total: string): StatementRow[] => {
    const [net, tax] = totalOf(list)
    const rest = minus(books[name], tax)
    if (!list.length && isZeroDecimal(rest)) return []
    return [
      { id: name, label: title, look: 'heading', values: [] },
      ...(by === 'rate' ? byRate(name, list) : byDocument(list)),
      ...(isZeroDecimal(rest) ? [] : [{ id: `${name}:rest`, label: translate('accounting.tax.rest', 'Manual entries and corrections of other periods'), look: 'line' as const, values: [null, rest] }]),
      { id: `${name}Total`, label: total, look: 'total', values: [net, books[name]] },
    ]
  }
  const body = [
    ...side('sales', rows.filter((row) => row.kind !== 'bill'), translate('accounting.tax.sales', 'Sales'), translate('accounting.tax.salesTotal', 'Tax on sales')),
    // Where tax on purchases can't be claimed back, it is part of the costs and not of what you pay.
    ...(!claims ? [] : side('purchases', rows.filter((row) => row.kind === 'bill'), translate('accounting.tax.purchases', 'Purchases'), translate('accounting.tax.purchasesTotal', 'Tax on purchases'))),
  ]
  const due = claims ? minus(books.sales, books.purchases) : books.sales
  return {
    currency: ask.currency,
    columns: [{ label: translate('accounting.tax.net', 'Before tax') }, { label: translate('accounting.tax.tax', 'Tax') }],
    rows: body.length ? [...body, {
      id: 'due',
      label: due.startsWith('-') ? translate('accounting.tax.back', 'Tax to get back') : translate('accounting.tax.due', 'Tax to pay'),
      look: 'result',
      values: [null, due.startsWith('-') ? negate(due) : due],
    }] : [],
    notes: body.length ? [{ text: translate('accounting.tax.note', 'This counts invoices and bills by their date, whether they are paid or not. Your accountant can tell you if other rules apply where you are. Payments to the tax office are left out.') }] : [],
  }
}
