"use client"

import * as React from 'react'
import Link from 'next/link'
import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, ChevronRight, ClipboardCheck, CreditCard, Package, Wallet } from 'lucide-react'
import { useLocale, useT, type TranslateFn } from '@open-mercato/shared/lib/i18n/context'
import { useOrganizationScopeVersion } from '@open-mercato/shared/lib/frontend/useOrganizationScope'
import type { DashboardWidgetComponentProps } from '@open-mercato/shared/modules/dashboard/widgets'
import { readApiResultOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { Spinner } from '@open-mercato/ui/primitives/spinner'
import { formatMoney } from '../../../../../lib/format'
import type { Attention, AttentionItem } from '../../../types'

const LOOKS: Record<AttentionItem['id'], { icon: typeof Wallet; href: string }> = {
  overdueInvoices: { icon: Wallet, href: '/backend/reports/accounts-receivable?by=document' },
  billsDue: { icon: CreditCard, href: '/backend/reports/accounts-payable?by=document' },
  lowStock: { icon: Package, href: '/backend/reports/low-stock' },
  approvals: { icon: ClipboardCheck, href: '/backend/approvals' },
}

const labelOf = (t: TranslateFn, id: AttentionItem['id']): string => ({
  overdueInvoices: t('reports.attention.overdueInvoices', 'Overdue invoices'),
  billsDue: t('reports.attention.billsDue', 'Supplier bills due within 7 days'),
  lowStock: t('reports.attention.lowStock', 'Products below reorder point'),
  approvals: t('reports.attention.approvals', 'Pending approvals'),
}[id])

/** The first thing on the home page: what someone should look at today, with a link to each list. */
export default function AttentionWidget({ mode, refreshToken, onRefreshStateChange }: DashboardWidgetComponentProps) {
  const t = useT()
  const locale = useLocale()
  const scopeVersion = useOrganizationScopeVersion()
  const loadError = t('reports.attention.error', 'We could not load this list.')
  const { data, error, isFetching } = useQuery({
    queryKey: ['reports', 'attention', scopeVersion, refreshToken],
    queryFn: () => readApiResultOrThrow<Attention>('/api/reports/attention', undefined, { errorMessage: loadError }),
    enabled: mode === 'view',
  })
  React.useEffect(() => onRefreshStateChange?.(isFetching), [isFetching, onRefreshStateChange])

  if (mode === 'settings') return <p className="text-sm text-muted-foreground">{t('reports.attention.settings', 'This widget has no settings. It shows what your role can access.')}</p>
  if (error) return <p className="text-sm text-destructive">{loadError}</p>
  if (!data) return <div className="flex h-24 items-center justify-center"><Spinner className="size-6 text-muted-foreground" /></div>

  const open = data.items.filter((item) => item.count > 0)
  if (!open.length) {
    return (
      <p className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
        <CheckCircle2 className="size-5 text-status-success-icon" aria-hidden="true" />
        {t('reports.attention.empty', 'Nothing needs your attention right now.')}
      </p>
    )
  }
  return (
    <ul className="divide-y">
      {open.map(({ id, count, amount }) => {
        const { icon: Icon, href } = LOOKS[id]
        return (
          <li key={id}>
            <Link href={href} className="flex items-center gap-3 py-3 text-sm hover:underline">
              <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="min-w-0 flex-1">{labelOf(t, id)}</span>
              {amount && data.currency ? <span className="tabular-nums text-muted-foreground">{formatMoney(amount, data.currency, locale)}</span> : null}
              <span className="font-semibold tabular-nums">{new Intl.NumberFormat(locale).format(count)}</span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
