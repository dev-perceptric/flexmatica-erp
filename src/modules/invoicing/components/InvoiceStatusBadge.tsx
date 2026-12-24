"use client"

import * as React from 'react'
import { useT, type TranslateFn } from '@open-mercato/shared/lib/i18n/context'
import { StatusBadge } from '@open-mercato/ui/primitives/status-badge'
import type { InvoiceStatus } from '../types'
import { STATUS_VARIANTS } from './format'

export function statusLabel(t: TranslateFn, status: InvoiceStatus): string {
  const labels: Record<InvoiceStatus, string> = {
    unpaid: t('invoicing.status.unpaid', 'Unpaid'),
    partly_paid: t('invoicing.status.partly_paid', 'Partially paid'),
    overdue: t('invoicing.status.overdue', 'Overdue'),
    paid: t('invoicing.status.paid', 'Paid'),
    credited: t('invoicing.status.credited', 'Credited'),
    canceled: t('invoicing.status.canceled', 'Canceled'),
  }
  return labels[status]
}

export function InvoiceStatusBadge({ status }: { status: InvoiceStatus }) {
  const t = useT()
  return <StatusBadge variant={STATUS_VARIANTS[status]} dot>{statusLabel(t, status)}</StatusBadge>
}
