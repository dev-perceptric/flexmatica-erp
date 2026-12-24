"use client"

import * as React from 'react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import type { InjectionWidgetComponentProps } from '@open-mercato/shared/modules/widgets/injection'
import { Alert, AlertDescription } from '@open-mercato/ui/primitives/alert'
import { Button } from '@open-mercato/ui/primitives/button'
import { CheckReturnDialog } from '../../../components/CheckReturnDialog'
import { useReturnActions, useReturnedGoods } from '../../../components/useReturnedGoods'

function WaitingReturns({ orderId }: { orderId: string }) {
  const t = useT()
  const { data } = useReturnedGoods(orderId)
  const { busy, send } = useReturnActions(orderId)
  const [openId, setOpenId] = React.useState<string | null>(null)
  const waiting = (data ?? []).filter((goods) => !goods.checked)
  const open = waiting.find((goods) => goods.id === openId)
  if (!waiting.length) return null

  return (
    <div className="space-y-2">
      {waiting.map((goods) => (
        <Alert key={goods.id} variant="info">
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
            <span className="min-w-0 flex-1 basis-64">{t('stock_shipping.returns.waiting', 'Return {number} is awaiting inspection and is not back in inventory yet.', { number: goods.number })}</span>
            <Button type="button" size="sm" onClick={() => setOpenId(goods.id)}>{t('stock_shipping.returns.check', 'Inspect return')}</Button>
          </AlertDescription>
        </Alert>
      ))}
      {open ? (
        <CheckReturnDialog
          goods={open}
          busy={busy}
          onClose={() => setOpenId(null)}
          onSave={(lines) => {
            void send('POST', { returnId: open.id, lines }, t('stock_shipping.returns.saved', 'Return inspected.')).then((saved) => { if (saved) setOpenId(null) })
          }}
        />
      ) : null}
    </div>
  )
}

export default function ReturnedGoodsWidget({ context }: InjectionWidgetComponentProps) {
  const orderId = (context as { record?: { id?: string } } | undefined)?.record?.id
  return orderId ? <WaitingReturns orderId={orderId} /> : null
}
