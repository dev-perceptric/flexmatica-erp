import { decimalToString, multiplyDecimals, roundDecimal } from '@open-mercato/shared/lib/decimal'
import { placesOf } from '../../../lib/amounts'
import type { Scope } from '../../../lib/commandScope'
import { currentRate } from '../../../lib/currency'
import type { Visit } from '../../../lib/http'
import { today } from '../../../lib/lists'
import { listOpenInvoices } from '../../invoicing/lib/read'
import { listBills } from '../../purchasing/lib/bills'
import type { Column, Note, Report, ReportRow } from '../types'
import { customerPages } from './customerPages'
import { sum, type Ask } from './report'

export type MoneyGroup = 'party' | 'document'

/** An invoice or a bill with something left to pay. `amount` is in the company's own currency, null without an exchange rate. */
export type Unpaid = { id: string; number: string; partyId: string | null; party: string | null; date: string | null; dueOn: string | null; amount: string | null }

type Foreign = Omit<Unpaid, 'amount'> & { due: string; currency: string }

async function inOwnCurrency({ ctx }: Visit, scope: Scope, currency: string, documents: Foreign[]): Promise<Unpaid[]> {
  const codes = [...new Set(documents.map((document) => document.currency))]
  const rates = new Map(await Promise.all(codes.map(async (code) => [code, await currentRate(ctx.container, scope, code, currency)] as const)))
  return documents.map(({ due, currency: own, ...document }) => {
    const rate = rates.get(own)
    return { ...document, amount: rate ? decimalToString(roundDecimal(multiplyDecimals(due, rate), placesOf(currency))) : null }
  })
}

const only = ({ tenantId, organizationId }: Scope) => ({ tenantId, organizationIds: [organizationId] })

export async function unpaidInvoices(visit: Visit, scope: Scope, currency: string): Promise<Unpaid[]> {
  const invoices = await listOpenInvoices(visit.ctx.container, only(scope))
  return inOwnCurrency(visit, scope, currency, invoices.map(({ customerId, customerName, issueDate, dueDate, ...invoice }) => ({ ...invoice, partyId: customerId, party: customerName, date: issueDate, dueOn: dueDate })))
}

export async function unpaidBills(visit: Visit, scope: Scope, currency: string): Promise<Unpaid[]> {
  const { items } = await listBills(visit.ctx.container, only(scope), { open: true, page: 1, pageSize: 100_000, sortField: 'dueOn', sortDir: 'asc' })
  return inOwnCurrency(visit, scope, currency, items.map((bill) => ({ id: bill.id, number: bill.number, partyId: bill.supplierId, party: bill.supplierName, date: bill.billedOn, dueOn: bill.dueOn, due: bill.due, currency: bill.currencyCode })))
}

/** Days after the due date. Zero or less means there is still time. */
export const daysLate = ({ dueOn }: Pick<Unpaid, 'dueOn'>, now = today()): number => (dueOn ? Math.round((Date.parse(now) - Date.parse(dueOn)) / 86_400_000) : 0)

const AGES = ['notDue', 'upTo30', 'upTo60', 'upTo90', 'older'] as const
export const ageOf = (days: number): (typeof AGES)[number] => (days <= 0 ? 'notDue' : days <= 30 ? 'upTo30' : days <= 60 ? 'upTo60' : days <= 90 ? 'upTo90' : 'older')

type Words = { party: string; unnamed: string; document: string; date: string; total: string; missing: (count: number) => string; partyHref: (id: string) => string | undefined; documentHref: (id: string) => string }

function moneyReport({ visit: { translate }, currency, query }: Ask<{ by: MoneyGroup }>, documents: Unpaid[], words: Words): Report {
  const counted = documents.flatMap((document) => (document.amount === null ? [] : [{ ...document, amount: document.amount, late: daysLate(document) }]))
  const missing = documents.length - counted.length
  const labels: Record<(typeof AGES)[number], string> = {
    notDue: translate('reports.ages.notDue', 'Not due yet'),
    upTo30: translate('reports.ages.upTo30', '1 to 30 days late'),
    upTo60: translate('reports.ages.upTo60', '31 to 60 days late'),
    upTo90: translate('reports.ages.upTo90', '61 to 90 days late'),
    older: translate('reports.ages.older', 'More than 90 days late'),
  }
  const totalOf = (entries: Array<{ amount: string }>) => sum(entries.map((entry) => entry.amount))
  const late = counted.filter((entry) => entry.late > 0)

  const byParty = (): ReportRow[] => {
    const groups = Map.groupBy(counted, (entry) => entry.partyId ?? `name:${entry.party ?? ''}`)
    return [...groups].map(([id, entries]): ReportRow => ({
      id,
      href: entries[0].partyId ? words.partyHref(entries[0].partyId) : undefined,
      values: {
        party: entries.findLast((entry) => entry.party)?.party ?? words.unnamed,
        ...Object.fromEntries(AGES.map((age) => [age, totalOf(entries.filter((entry) => ageOf(entry.late) === age))])),
        total: totalOf(entries),
      },
    })).sort((left, right) => Number(right.values.total) - Number(left.values.total))
  }
  const byDocument = (): ReportRow[] => counted
    .toSorted((left, right) => right.late - left.late || Number(right.amount) - Number(left.amount))
    .map((entry) => ({
      id: entry.id,
      href: words.documentHref(entry.id),
      values: { number: entry.number, party: entry.party ?? words.unnamed, date: entry.date, dueOn: entry.dueOn, late: entry.late > 0 ? String(entry.late) : null, total: entry.amount },
    }))

  const total: Column = { key: 'total', label: translate('reports.fields.leftToPay', 'Left to pay'), kind: 'money' }
  const party: Column = { key: 'party', label: words.party, kind: 'text' }
  const rows = query.by === 'party' ? byParty() : byDocument()
  const notes: Note[] = missing ? [{ text: words.missing(missing), link: { href: '/backend/exchange-rates', label: translate('reports.notes.addRate', 'Add an exchange rate') } }] : []
  return {
    currency,
    figures: [
      { key: 'total', label: words.total, kind: 'money', value: totalOf(counted) },
      { key: 'late', label: translate('reports.fields.overdue', 'Overdue'), kind: 'money', value: totalOf(late) },
      { key: 'soon', label: translate('reports.fields.dueSoon', 'Due in the next 7 days'), kind: 'money', value: totalOf(counted.filter((entry) => entry.dueOn && entry.late <= 0 && entry.late >= -7)) },
    ],
    columns: query.by === 'party'
      ? [party, total, ...AGES.map((age): Column => ({ key: age, label: labels[age], kind: 'money' }))]
      : [
          { key: 'number', label: words.document, kind: 'text' },
          total,
          party,
          { key: 'date', label: words.date, kind: 'day' },
          { key: 'dueOn', label: translate('reports.fields.dueOn', 'Due'), kind: 'day' },
          { key: 'late', label: translate('reports.fields.daysLate', 'Days late'), kind: 'quantity' },
        ],
    rows,
    total: rows.length,
    notes,
  }
}

export async function receivablesReport(ask: Ask<{ by: MoneyGroup }>): Promise<Report> {
  const { translate } = ask.visit
  const invoices = await unpaidInvoices(ask.visit, ask.scope, ask.currency)
  const pages = await customerPages(ask.visit, ask.scope, invoices.map((invoice) => invoice.partyId))
  return moneyReport(ask, invoices, {
    party: translate('reports.fields.customer', 'Customer'),
    unnamed: translate('reports.groups.noCustomer', 'Without a customer record'),
    document: translate('reports.fields.invoice', 'Invoice'),
    date: translate('reports.fields.invoiceDate', 'Invoice date'),
    total: translate('reports.fields.owedToYou', 'Owed to you'),
    missing: (count) => translate('reports.notes.invoicesNoRate', 'Not counted, because there is no exchange rate for their currency: {count} invoices.', { count }),
    partyHref: (id) => pages.get(id),
    documentHref: (id) => `/backend/invoices/${id}`,
  })
}

export async function payablesReport(ask: Ask<{ by: MoneyGroup }>): Promise<Report> {
  const { translate } = ask.visit
  return moneyReport(ask, await unpaidBills(ask.visit, ask.scope, ask.currency), {
    party: translate('reports.fields.supplier', 'Supplier'),
    unnamed: translate('reports.groups.noSupplier', 'Unknown supplier'),
    document: translate('reports.fields.bill', 'Bill'),
    date: translate('reports.fields.billDate', 'Bill date'),
    total: translate('reports.fields.youOwe', 'You owe'),
    missing: (count) => translate('reports.notes.billsNoRate', 'Not counted, because there is no exchange rate for their currency: {count} bills.', { count }),
    partyHref: (id) => `/backend/suppliers/${id}`,
    documentHref: (id) => `/backend/supplier-bills/${id}`,
  })
}
