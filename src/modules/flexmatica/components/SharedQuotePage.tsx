"use client"

import * as React from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import { LoadingMessage } from '@open-mercato/ui/backend/detail'
import { apiCall } from '@open-mercato/ui/backend/utils/apiCall'
import { Alert, AlertDescription } from '@open-mercato/ui/primitives/alert'
import { Button } from '@open-mercato/ui/primitives/button'
import { EmptyState } from '@open-mercato/ui/primitives/empty-state'
import { PictureEmptyState } from '../../../components/pictures/PictureEmptyState'
import { formatMoney } from '../../../lib/format'
import { customerParty } from '../../invoicing/components/customerParty'
import { DocumentSheet, type SheetRow } from '../../invoicing/components/DocumentSheet'
import { PrintPage } from '../../invoicing/components/PrintPage'
import type { Charge } from '../../invoicing/types'
import type { SharedQuote } from '../types'

/** What a customer opens from the email with a quote. They can read, print and accept it without an account. */
export default function SharedQuotePage({ params }: { params?: { token?: string } }) {
  const t = useT()
  const locale = useLocale()
  const token = params?.token ?? ''
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['flexmatica', 'quote', token],
    queryFn: async (): Promise<SharedQuote | null> => {
      const call = await apiCall<SharedQuote>(`/api/flexmatica/quotes/${encodeURIComponent(token)}`)
      if (call.status === 404) return null
      if (!call.ok || !call.result) throw new Error(`Quote did not load: ${call.status}`)
      return call.result
    },
    refetchOnWindowFocus: false,
  })
  const accept = useMutation({
    mutationFn: async () => {
      const call = await apiCall<{ orderNumber?: string; error?: string }>('/api/sales/quotes/accept', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token }),
      })
      if (!call.ok || !call.result?.orderNumber) throw new Error(call.result?.error ?? '')
      return call.result.orderNumber
    },
  })

  const chargeLabel = ({ kind, label }: Charge): string =>
    label ?? (kind === 'shipping' ? t('invoicing.charges.shipping', 'Shipping') : kind === 'discount' ? t('invoicing.charges.discount', 'Discount') : t('invoicing.charges.other', 'Other charges'))

  const sheet = ({ quote, lines, charges, seller }: SharedQuote) => {
    const money = (amount: string) => formatMoney(amount, quote.currency, locale)
    const totals: SheetRow[] = [
      { label: t('invoicing.sheet.subtotal', 'Subtotal'), value: money(quote.linesTotal) },
      ...charges.map((charge) => ({ label: chargeLabel(charge), value: money(charge.amount) })),
      { label: t('invoicing.sheet.tax', 'Tax'), value: money(quote.tax) },
      { label: t('invoicing.fields.total', 'Total'), value: money(quote.total), strong: true },
    ]
    return (
      <DocumentSheet
        title={t('flexmatica.quote.title', 'Quote')}
        label={t('flexmatica.quote.label', 'Quote {number}', { number: quote.number })}
        number={quote.number}
        canceled={false}
        currency={quote.currency}
        seller={seller}
        party={{ ...customerParty(t, quote.billTo), label: t('flexmatica.quote.for', 'Quote for') }}
        facts={quote.validUntil ? [{ label: t('flexmatica.quote.validUntil', 'Valid until'), value: new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(quote.validUntil)) }] : []}
        lines={lines}
        unnamedLine={t('invoicing.sheet.item', 'Item')}
        totals={totals}
      />
    )
  }

  return (
    <>
      {/* The link is private to the customer, so search engines should leave it out. */}
      <meta name="robots" content="noindex, nofollow" />
      <meta name="referrer" content="no-referrer" />
      {isLoading ? <LoadingMessage label={t('flexmatica.quote.loading', 'Loading quote…')} /> : null}
      {error ? (
        <EmptyState
          title={t('flexmatica.quote.loadError', 'We could not load this quote.')}
          actions={<Button variant="outline" onClick={() => { void refetch() }}>{t('app.actions.retry', 'Try again')}</Button>}
        />
      ) : null}
      {data === null ? (
        <PictureEmptyState picture="plug" title={t('flexmatica.quote.notFound', 'This link does not work anymore.')} description={t('flexmatica.quote.notFoundHint', 'If you accepted this quote before, it is already an order. Otherwise, please ask the sender for a new link.')} />
      ) : null}
      {data ? (
        <PrintPage number={data.quote.number}>
          {accept.data ? (
            <Alert status="success">
              <AlertDescription>{t('flexmatica.quote.accepted', 'Thank you. You accepted this quote. Your order number is {number}.', { number: accept.data })}</AlertDescription>
            </Alert>
          ) : data.state === 'open' ? null : (
            <Alert status="warning">
              <AlertDescription>
                {data.state === 'expired'
                  ? t('flexmatica.quote.expired', 'This quote is no longer valid. Please ask {seller} for a new one.', { seller: data.seller.businessName })
                  : t('flexmatica.quote.closed', 'This quote can no longer be accepted online. Please contact {seller}.', { seller: data.seller.businessName })}
              </AlertDescription>
            </Alert>
          )}
          {sheet(data)}
          {data.state === 'open' && !accept.data ? (
            <div className="flex flex-col items-stretch gap-3 border-t pt-6 sm:items-end print:hidden">
              {accept.error ? (
                <Alert status="error" className="w-full">
                  <AlertDescription>{accept.error.message || t('flexmatica.quote.acceptError', 'We could not save your answer. Please try again.')}</AlertDescription>
                </Alert>
              ) : null}
              <Button type="button" size="lg" disabled={accept.isPending} onClick={() => accept.mutate()}>
                {accept.isPending ? t('flexmatica.quote.accepting', 'Saving…') : t('flexmatica.quote.accept', 'Accept this quote')}
              </Button>
              <p className="text-sm text-muted-foreground">{t('flexmatica.quote.acceptHint', 'Accepting places the order with {seller}.', { seller: data.seller.businessName })}</p>
            </div>
          ) : null}
        </PrintPage>
      ) : null}
    </>
  )
}
