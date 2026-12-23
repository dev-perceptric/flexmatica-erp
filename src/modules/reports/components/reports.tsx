"use client"

import { useT, type TranslateFn } from '@open-mercato/shared/lib/i18n/context'
import { ReportPage } from './ReportPage'

const noSales = (t: TranslateFn) => ({
  picture: 'bars' as const,
  title: t('reports.sales.empty', 'No sales in this period'),
  description: t('reports.sales.emptyHint', 'Confirmed orders show up here. Try a longer period.'),
})

export function SalesReport() {
  const t = useT()
  return (
    <ReportPage
      report="sales"
      title={t('reports.sales.title', 'Sales')}
      description={t('reports.sales.description', 'Confirmed orders by the day they were placed, less returns.')}
      chart={{ value: 'net', label: t('reports.fields.net', 'Sales before tax') }}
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
      title={t('reports.profit.title', 'Profit')}
      description={t('reports.profit.description', 'Sales before tax, less what the products cost on average when they were sold. Wages, rent and what you pay for delivery are not included.')}
      chart={{ value: 'profit', label: t('reports.fields.profit', 'Profit') }}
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
      title={t('reports.stockValue.title', 'Stock value')}
      description={t('reports.stockValue.description', 'What is on your shelves right now, at the average cost.')}
      groups={[
        { value: 'product', label: t('reports.by.product', 'Product') },
        { value: 'warehouse', label: t('reports.by.warehouse', 'Warehouse') },
      ]}
      empty={{ picture: 'shelves', title: t('reports.stockValue.empty', 'Nothing in stock'), description: t('reports.stockValue.emptyHint', 'Receive products first. Then you can see what they are worth here.') }}
    />
  )
}

export function LowStockReport() {
  const t = useT()
  return (
    <ReportPage
      report="low-stock"
      title={t('reports.lowStock.title', 'Low stock')}
      description={t('reports.lowStock.description', 'Products at or below their reorder point, all warehouses together.')}
      empty={{ picture: 'rack', title: t('reports.lowStock.empty', 'Nothing runs low'), description: t('reports.lowStock.emptyHint', 'Set a reorder point for a product under Warehouses, and it shows up here in time.') }}
    />
  )
}

export function ReceivablesReport() {
  const t = useT()
  return (
    <ReportPage
      report="money-owed-to-you"
      title={t('reports.receivables.title', 'Money owed to you')}
      description={t('reports.receivables.description', 'Invoices your customers still have to pay, by how late they are.')}
      groups={[
        { value: 'party', label: t('reports.by.customer', 'Customer') },
        { value: 'document', label: t('reports.by.invoice', 'Invoice') },
      ]}
      empty={{ picture: 'coins', title: t('reports.receivables.empty', 'Everything is paid'), description: t('reports.receivables.emptyHint', 'Invoices with something left to pay show up here.') }}
    />
  )
}

export function PayablesReport() {
  const t = useT()
  return (
    <ReportPage
      report="money-you-owe"
      title={t('reports.payables.title', 'Money you owe')}
      description={t('reports.payables.description', 'Bills from suppliers you still have to pay, by how late they are.')}
      groups={[
        { value: 'party', label: t('reports.by.supplier', 'Supplier') },
        { value: 'document', label: t('reports.by.bill', 'Bill') },
      ]}
      empty={{ picture: 'coins', title: t('reports.payables.empty', 'Nothing to pay'), description: t('reports.payables.emptyHint', 'Supplier bills with something left to pay show up here.') }}
    />
  )
}
