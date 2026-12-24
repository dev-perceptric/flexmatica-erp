"use client"

import { useT, type TranslateFn } from '@open-mercato/shared/lib/i18n/context'
import { ReportPage } from './ReportPage'

const noSales = (t: TranslateFn) => ({
  picture: 'bars' as const,
  title: t('reports.sales.empty', 'No sales in this period'),
  description: t('reports.sales.emptyHint', 'Confirmed sales orders appear here. Try a longer period.'),
})

export function SalesReport() {
  const t = useT()
  return (
    <ReportPage
      report="sales"
      title={t('reports.sales.title', 'Sales')}
      description={t('reports.sales.description', 'Confirmed sales orders by order date, net of returns.')}
      chart={{ value: 'net', label: t('reports.fields.net', 'Net sales (excl. tax)') }}
      groups={[
        { value: 'date', label: t('reports.by.date', 'Date') },
        { value: 'customer', label: t('reports.by.customer', 'Customer') },
        { value: 'product', label: t('reports.by.product', 'Product') },
        { value: 'channel', label: t('reports.by.channel', 'Sales channel') },
      ]}
      empty={noSales(t)}
    />
  )
}

export function ProfitReport() {
  const t = useT()
  return (
    <ReportPage
      report="profit"
      title={t('reports.profit.title', 'Gross profit')}
      description={t('reports.profit.description', 'Net sales less cost of goods sold, at average cost. Operating expenses such as wages, rent and freight are not included.')}
      chart={{ value: 'profit', label: t('reports.fields.profit', 'Gross profit') }}
      groups={[
        { value: 'date', label: t('reports.by.date', 'Date') },
        { value: 'customer', label: t('reports.by.customer', 'Customer') },
        { value: 'product', label: t('reports.by.product', 'Product') },
      ]}
      empty={noSales(t)}
    />
  )
}

export function StockValueReport() {
  const t = useT()
  return (
    <ReportPage
      report="stock-value"
      title={t('reports.stockValue.title', 'Inventory valuation')}
      description={t('reports.stockValue.description', 'Inventory on hand, valued at weighted average cost.')}
      groups={[
        { value: 'product', label: t('reports.by.product', 'Product') },
        { value: 'warehouse', label: t('reports.by.warehouse', 'Warehouse') },
      ]}
      empty={{ picture: 'shelves', title: t('reports.stockValue.empty', 'No inventory on hand'), description: t('reports.stockValue.emptyHint', 'Receive products first to see their value here.') }}
    />
  )
}

export function LowStockReport() {
  const t = useT()
  return (
    <ReportPage
      report="low-stock"
      title={t('reports.lowStock.title', 'Low stock')}
      description={t('reports.lowStock.description', 'Products at or below their reorder point, across all warehouses.')}
      empty={{ picture: 'rack', title: t('reports.lowStock.empty', 'No products below reorder point'), description: t('reports.lowStock.emptyHint', 'Set a reorder point for each product under Warehouses to receive replenishment alerts.') }}
    />
  )
}

export function ReceivablesReport() {
  const t = useT()
  return (
    <ReportPage
      report="accounts-receivable"
      title={t('reports.receivables.title', 'Accounts receivable')}
      description={t('reports.receivables.description', 'Accounts receivable aging: unpaid customer invoices by days past due.')}
      groups={[
        { value: 'party', label: t('reports.by.customer', 'Customer') },
        { value: 'document', label: t('reports.by.invoice', 'Invoice') },
      ]}
      empty={{ picture: 'coins', title: t('reports.receivables.empty', 'No outstanding receivables'), description: t('reports.receivables.emptyHint', 'Invoices with a balance due appear here.') }}
    />
  )
}

export function PayablesReport() {
  const t = useT()
  return (
    <ReportPage
      report="accounts-payable"
      title={t('reports.payables.title', 'Accounts payable')}
      description={t('reports.payables.description', 'Accounts payable aging: unpaid supplier bills by days past due.')}
      groups={[
        { value: 'party', label: t('reports.by.supplier', 'Supplier') },
        { value: 'document', label: t('reports.by.bill', 'Bill') },
      ]}
      empty={{ picture: 'coins', title: t('reports.payables.empty', 'No outstanding payables'), description: t('reports.payables.emptyHint', 'Supplier bills with a balance due appear here.') }}
    />
  )
}
