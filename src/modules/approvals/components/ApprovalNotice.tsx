"use client"

import * as React from 'react'
import { useLocale, useT, type TranslateFn } from '@open-mercato/shared/lib/i18n/context'
import { Alert, AlertDescription } from '@open-mercato/ui/primitives/alert'
import { Button } from '@open-mercato/ui/primitives/button'
import type { ApprovalKind } from '../../../lib/approvalGate'
import { formatDay, formatMoney } from '../../../lib/format'
import type { ApprovalView } from '../types'
import { DeclineDialog, NoteDialog } from './NoteDialog'
import { useApproval, useApprovalActions } from './useApprovals'

const VARIANTS = { needed: 'warning', raised: 'warning', waiting: 'info', declined: 'destructive', approved: 'success' } as const

function messageOf(t: TranslateFn, locale: string | undefined, view: ApprovalView): string {
  const { state, request } = view
  const money = (amount: string | null, currency: string | null) => (amount !== null && currency ? formatMoney(amount, currency, locale) : amount ?? '')
  const person = (name: string | null | undefined) => name ?? t('approvals.someone', 'A user')
  if (state === 'waiting') return t('approvals.notice.waiting', 'Pending approval. Requested by {person} on {date}.', { person: person(request?.requestedBy), date: formatDay(request?.requestedAt.slice(0, 10), locale) })
  if (state === 'declined') return t('approvals.notice.declined', '{person} rejected this order.', { person: person(request?.decidedBy) })
  if (state === 'approved') return t('approvals.notice.approved', '{person} approved this order up to {amount}.', { person: person(request?.decidedBy), amount: money(view.approvedUpTo, view.currencyCode) })
  if (state === 'raised') return t('approvals.notice.raised', 'The total now exceeds the approved amount of {amount}, so this order requires approval again.', { amount: money(view.approvedUpTo, view.currencyCode) })
  return t('approvals.notice.needed', 'Orders above {limit} require approval.', { limit: money(view.limit, view.limitCurrency) })
}

/** At the top of an order: whether it needs approval, who gave it, and what this person can do about it. */
export function ApprovalNotice({ kind, recordId, version }: { kind: ApprovalKind; recordId: string; version: string }) {
  const t = useT()
  const locale = useLocale()
  const { data } = useApproval(kind, recordId, version)
  const { busy, send } = useApprovalActions()
  const [dialog, setDialog] = React.useState<'ask' | 'decline' | null>(null)
  if (!data?.state) return null

  const { state, request, total } = data
  const resourceKind = 'approvals.request'
  const isWaiting = state === 'waiting' && request
  const words = isWaiting ? request.note : state === 'declined' ? request?.reason : null
  const close = (saved: unknown) => { if (saved) setDialog(null) }

  const ask = (note: string) => send({ method: 'POST', url: '/api/approvals/requests', body: { kind, recordId, note }, resourceKind }, t('approvals.asked', 'Approval request submitted.')).then(close)
  const approve = () => send(isWaiting
    ? { method: 'PUT', url: `/api/approvals/requests/${request.id}`, body: { decision: 'approve', amount: total }, updatedAt: request.updatedAt, resourceKind }
    : { method: 'PUT', url: '/api/approvals/requests', body: { kind, recordId, amount: total }, resourceKind }, t('approvals.approved', 'Order approved.'))
  const decline = (reason: string) => send({ method: 'PUT', url: `/api/approvals/requests/${request?.id}`, body: { decision: 'decline', amount: total, reason }, updatedAt: request?.updatedAt, resourceKind }, t('approvals.declined', 'Order rejected.')).then(close)
  const withdraw = () => send({ method: 'DELETE', url: `/api/approvals/requests/${request?.id}`, updatedAt: request?.updatedAt, resourceKind }, t('approvals.withdrawn', 'Request withdrawn.'))

  return (
    <>
      <Alert variant={VARIANTS[state]}>
        <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
          <span className="min-w-0 flex-1 basis-64 space-y-1">
            <span className="block">{messageOf(t, locale, data)}</span>
            {words ? <span className="block whitespace-pre-line break-words">“{words}”</span> : null}
          </span>
          <span className="flex flex-wrap gap-2">
            {data.canWithdraw ? <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => { void withdraw() }}>{t('approvals.actions.withdraw', 'Withdraw request')}</Button> : null}
            {data.canAsk ? <Button type="button" size="sm" variant={data.canDecide ? 'outline' : 'default'} disabled={busy} onClick={() => setDialog('ask')}>{state === 'declined' ? t('approvals.actions.askAgain', 'Resubmit for approval') : t('approvals.actions.ask', 'Request approval')}</Button> : null}
            {data.canDecide && isWaiting ? <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setDialog('decline')}>{t('approvals.actions.decline', 'Reject')}</Button> : null}
            {data.canDecide ? <Button type="button" size="sm" disabled={busy} onClick={() => { void approve() }}>{t('approvals.actions.approve', 'Approve')}</Button> : null}
          </span>
        </AlertDescription>
      </Alert>
      {dialog === 'ask' ? (
        <NoteDialog
          title={t('approvals.ask.title', 'Request approval')}
          description={t('approvals.ask.hint', 'Users with approval permissions are notified.')}
          label={t('approvals.ask.note', 'Note for the approver (optional)')}
          confirmText={t('approvals.ask.send', 'Submit request')}
          busy={busy}
          onSave={(note) => { void ask(note) }}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog === 'decline' ? <DeclineDialog busy={busy} onSave={(reason) => { void decline(reason) }} onClose={() => setDialog(null)} /> : null}
    </>
  )
}
