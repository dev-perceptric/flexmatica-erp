"use client"

import * as React from 'react'
import type { InjectionWidgetComponentProps } from '@open-mercato/shared/modules/widgets/injection'
import { ApprovalNotice } from '../../../components/ApprovalNotice'

type OrderPage = { kind?: string; record?: { id?: string; updatedAt?: string | null; grandTotalGrossAmount?: unknown; status?: string | null } }

export default function ApprovalNoticeWidget({ context }: InjectionWidgetComponentProps) {
  const { kind, record } = (context as OrderPage | undefined) ?? {}
  if (!record?.id) return null
  const version = [record.updatedAt, record.grandTotalGrossAmount, record.status].join('|')
  return <ApprovalNotice kind={kind === 'purchase_order' ? 'purchase_order' : 'sales_order'} recordId={record.id} version={version} />
}
