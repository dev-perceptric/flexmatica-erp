"use client"

import * as React from 'react'
import type { InjectionWidgetComponentProps } from '@open-mercato/shared/modules/widgets/injection'
import { BillAccounts } from '../../../components/BillAccounts'

type BillPage = { record?: { id?: string; updatedAt?: string | null } }

export default function BillAccountsWidget({ context }: InjectionWidgetComponentProps) {
  const { record } = (context as BillPage | undefined) ?? {}
  return record?.id ? <BillAccounts billId={record.id} version={record.updatedAt ?? ''} /> : null
}
