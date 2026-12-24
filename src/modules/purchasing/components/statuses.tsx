"use client"

import * as React from 'react'
import { useT, type TranslateFn } from '@open-mercato/shared/lib/i18n/context'
import { StatusBadge, type StatusBadgeVariant } from '@open-mercato/ui/primitives/status-badge'
import type { BillStatus, OrderProgress } from '../types'

const ORDER_VARIANTS: Record<OrderProgress, StatusBadgeVariant> = { draft: 'neutral', ordered: 'info', partly_received: 'warning', received: 'success', closed: 'neutral', canceled: 'neutral' }
const BILL_VARIANTS: Record<BillStatus, StatusBadgeVariant> = { unpaid: 'info', partly_paid: 'warning', overdue: 'error', paid: 'success', canceled: 'neutral' }

export const orderStatusLabel = (t: TranslateFn, status: OrderProgress): string => ({
  draft: t('purchasing.orderStatus.draft', 'Draft'),
  ordered: t('purchasing.orderStatus.ordered', 'Ordered'),
  partly_received: t('purchasing.orderStatus.partly_received', 'Partially received'),
  received: t('purchasing.orderStatus.received', 'Received'),
  closed: t('purchasing.orderStatus.closed', 'Closed'),
  canceled: t('purchasing.orderStatus.canceled', 'Canceled'),
}[status])

export const billStatusLabel = (t: TranslateFn, status: BillStatus): string => ({
  unpaid: t('purchasing.billStatus.unpaid', 'Unpaid'),
  partly_paid: t('purchasing.billStatus.partly_paid', 'Partially paid'),
  overdue: t('purchasing.billStatus.overdue', 'Overdue'),
  paid: t('purchasing.billStatus.paid', 'Paid'),
  canceled: t('purchasing.billStatus.canceled', 'Canceled'),
}[status])

export function OrderStatusBadge({ status }: { status: OrderProgress }) {
  const t = useT()
  return <StatusBadge variant={ORDER_VARIANTS[status]} dot>{orderStatusLabel(t, status)}</StatusBadge>
}

export function BillStatusBadge({ status }: { status: BillStatus }) {
  const t = useT()
  return <StatusBadge variant={BILL_VARIANTS[status]} dot>{billStatusLabel(t, status)}</StatusBadge>
}
