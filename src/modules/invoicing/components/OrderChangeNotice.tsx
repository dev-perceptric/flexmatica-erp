"use client"

import * as React from 'react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { Alert, AlertDescription } from '@open-mercato/ui/primitives/alert'
import type { InvoiceSummary } from '../types'

/** Tells people that an invoice no longer matches its order, and what they can do about it. */
export function OrderChangeNotice({ change }: { change: InvoiceSummary['orderChange'] }) {
  const t = useT()
  if (!change) return null
  return (
    <Alert variant="warning">
      <AlertDescription>
        {change === 'canceled'
          ? t('invoicing.detail.orderCanceled', 'The order was canceled after this invoice was made. If the customer owes nothing, cancel this invoice too.')
          : t('invoicing.detail.orderChanged', 'The order total changed after this invoice was made. To bill the new total, cancel this invoice and create a new one from the order.')}
      </AlertDescription>
    </Alert>
  )
}
