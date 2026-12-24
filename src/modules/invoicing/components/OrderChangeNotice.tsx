"use client"

import * as React from 'react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { Alert, AlertDescription } from '@open-mercato/ui/primitives/alert'
import type { InvoiceSummary } from '../types'

/** Tells people that an invoice no longer matches its order, and what they can do about it. */
export function OrderChangeNotice({ change, action }: { change: InvoiceSummary['orderChange']; action?: React.ReactNode }) {
  const t = useT()
  if (!change) return null
  const texts = {
    canceled: t('invoicing.detail.orderCanceled', 'The order was canceled after this invoice was issued. If no balance is due, cancel the invoice too.'),
    lower: t('invoicing.detail.orderLower', 'The order total is now lower than this invoice. Issue a credit note for the difference.'),
    higher: t('invoicing.detail.orderHigher', 'The order total now exceeds this invoice. To bill the new total, cancel this invoice and issue a new one from the order.'),
  }
  return (
    <Alert variant="warning">
      <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
        <span className="min-w-0 flex-1 basis-64">{texts[change]}</span>
        {action}
      </AlertDescription>
    </Alert>
  )
}
