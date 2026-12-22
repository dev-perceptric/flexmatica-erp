"use client"

import * as React from 'react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import type { InjectionWidgetComponentProps } from '@open-mercato/shared/modules/widgets/injection'
import { useConfirmDialog } from '@open-mercato/ui/backend/confirm-dialog'
import { Button } from '@open-mercato/ui/primitives/button'
import { useReturnActions, useReturnedGoods } from '../../../components/useReturnedGoods'

function CheckedReturns({ orderId }: { orderId: string }) {
  const t = useT()
  const { data } = useReturnedGoods(orderId)
  const { busy, send } = useReturnActions(orderId)
  const { confirm, ConfirmDialogElement } = useConfirmDialog()
  const checked = (data ?? []).filter((goods) => goods.checked)
  if (!checked.length) return null

  const reopen = async (returnId: string) => {
    const confirmed = await confirm({
      title: t('stock_shipping.returns.reopenTitle', 'Check these goods again?'),
      text: t('stock_shipping.returns.reopenText', 'What went back on the shelf comes out of stock until you check the goods again.'),
      confirmText: t('stock_shipping.returns.reopen', 'Check again'),
      cancelText: t('stock_shipping.returns.close', 'Close'),
    })
    if (confirmed) await send('DELETE', { returnId }, t('stock_shipping.returns.reopened', 'You can check these goods again now.'))
  }

  return (
    <section className="space-y-2" aria-label={t('stock_shipping.returns.title', 'Returned goods')}>
      <p className="text-sm font-semibold">{t('stock_shipping.returns.title', 'Returned goods')}</p>
      <ul className="divide-y rounded-lg border bg-card">
        {checked.map((goods) => (
          <li key={goods.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
            <div className="min-w-0 flex-1 basis-64 space-y-1">
              <p className="font-medium">{goods.number}</p>
              {goods.lines.map((line) => (
                <p key={line.id} className="text-muted-foreground">
                  {t('stock_shipping.returns.result', '{name}: {restocked} back on the shelf, {lost} written off', {
                    name: line.name ?? t('stock_shipping.returns.item', 'Item'),
                    restocked: line.restocked ?? '0',
                    lost: String(Math.round((Number(line.returned) - Number(line.restocked)) * 10_000) / 10_000),
                  })}
                </p>
              ))}
            </div>
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => { void reopen(goods.id) }}>{t('stock_shipping.returns.reopen', 'Check again')}</Button>
          </li>
        ))}
      </ul>
      {ConfirmDialogElement}
    </section>
  )
}

export default function CheckedReturnsWidget({ context }: InjectionWidgetComponentProps) {
  const orderId = (context as { record?: { id?: string } } | undefined)?.record?.id
  return orderId ? <CheckedReturns orderId={orderId} /> : null
}
