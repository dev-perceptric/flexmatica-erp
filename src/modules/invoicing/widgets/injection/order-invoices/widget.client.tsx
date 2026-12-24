"use client"

import * as React from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { formatPriceWithCurrency } from '@open-mercato/core/modules/sales/components/PriceWithCurrency'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import type { InjectionWidgetComponentProps } from '@open-mercato/shared/modules/widgets/injection'
import { ErrorMessage, LoadingMessage, TabEmptyState } from '@open-mercato/ui/backend/detail'
import { readApiResultOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { Button } from '@open-mercato/ui/primitives/button'
import { InvoiceStatusBadge } from '../../../components/InvoiceStatusBadge'
import { OrderChangeNotice } from '../../../components/OrderChangeNotice'
import { formatDay } from '../../../components/format'
import { INVOICES_KEY, useInvoiceActions } from '../../../components/useInvoiceActions'
import { toDay } from '../../../../../lib/format'
import type { InvoiceList } from '../../../types'

export default function OrderInvoicesWidget({ context }: InjectionWidgetComponentProps) {
  const t = useT()
  const locale = useLocale()
  const router = useRouter()
  const { busy, send } = useInvoiceActions()
  const orderId = (context as { record?: { id?: string } } | undefined)?.record?.id
  const { data, isLoading, error } = useQuery({
    queryKey: [INVOICES_KEY, 'order', orderId],
    queryFn: () => readApiResultOrThrow<InvoiceList>(`/api/invoicing/invoices?pageSize=100&orderId=${orderId}`),
    enabled: Boolean(orderId),
    // Payments are recorded on the next tab, so balances may have changed since the last look.
    refetchOnMount: 'always',
  })

  if (!orderId) return null
  if (isLoading) return <LoadingMessage label={t('invoicing.order.loading', 'Loading invoices…')} />
  if (error || !data) return <ErrorMessage label={t('invoicing.list.loadError', 'We could not load your invoices.')} />

  const create = async () => {
    const saved = await send({ method: 'POST', url: '/api/invoicing/invoices', body: { orderId, today: toDay(new Date()) } }, t('invoicing.order.created', 'Invoice created.'))
    if (saved) router.push(`/backend/invoices/${saved.id}`)
  }
  const createLabel = t('invoicing.actions.create', 'Create invoice')

  if (!data.items.length) {
    return (
      <TabEmptyState
        title={t('invoicing.order.empty', 'This order has no invoice yet')}
        description={t('invoicing.order.emptyHint', 'The invoice takes its lines, prices and customer from this order.')}
        action={{ label: createLabel, onClick: () => { void create() }, disabled: busy }}
      />
    )
  }

  const changed = data.items.find((invoice) => invoice.orderChange)
  return (
    <div className="space-y-4">
      <OrderChangeNotice
        change={changed?.orderChange ?? null}
        action={changed ? <Button asChild size="sm" variant="outline"><Link href={`/backend/invoices/${changed.id}`}>{t('invoicing.actions.openInvoice', 'Open invoice')}</Link></Button> : null}
      />
      <ul className="divide-y rounded-lg border bg-card">
        {data.items.map((invoice) => (
          <li key={invoice.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 p-4 text-sm">
            <div className="space-y-1">
              <Link className="font-medium underline-offset-4 hover:underline" href={`/backend/invoices/${invoice.id}`}>{invoice.number}</Link>
              <p className="text-muted-foreground">{t('invoicing.order.dueOn', 'Due {date}', { date: formatDay(invoice.dueDate, locale) })}</p>
            </div>
            <div className="flex items-center gap-4">
              <p className="text-right tabular-nums">
                {formatPriceWithCurrency(invoice.due, invoice.currency, '—', locale)}
                <span className="block text-xs text-muted-foreground">{t('invoicing.order.ofTotal', 'outstanding of {total}', { total: formatPriceWithCurrency(invoice.total, invoice.currency, '—', locale) })}</span>
                {Number(invoice.credited) > 0 ? (
                  <span className="block text-xs text-muted-foreground">{t('invoicing.order.credited', '{amount} credited', { amount: formatPriceWithCurrency(invoice.credited, invoice.currency, '—', locale) })}</span>
                ) : null}
              </p>
              <InvoiceStatusBadge status={invoice.status} />
            </div>
          </li>
        ))}
      </ul>
      {data.items.every((invoice) => invoice.status === 'canceled') ? (
        <Button type="button" onClick={() => { void create() }} disabled={busy}>{createLabel}</Button>
      ) : null}
    </div>
  )
}
