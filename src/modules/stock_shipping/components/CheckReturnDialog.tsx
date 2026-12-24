"use client"

import * as React from 'react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { useDialogKeyHandler } from '@open-mercato/ui/hooks/useDialogKeyHandler'
import { Button } from '@open-mercato/ui/primitives/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@open-mercato/ui/primitives/dialog'
import { FormField } from '@open-mercato/ui/primitives/form-field'
import { Input } from '@open-mercato/ui/primitives/input'
import type { ReturnedGoods } from '../lib/returns'

type Props = { goods: ReturnedGoods; busy: boolean; onSave: (lines: Array<{ returnLineId: string; restocked: string }>) => void; onClose: () => void }

export function CheckReturnDialog({ goods, busy, onSave, onClose }: Props) {
  const t = useT()
  const [amounts, setAmounts] = React.useState<Record<string, string>>(() => Object.fromEntries(goods.lines.map((line) => [line.id, line.returned])))
  const isWrong = (line: ReturnedGoods['lines'][number]) => !/^\d+(\.\d{1,4})?$/.test(amounts[line.id] ?? '') || Number(amounts[line.id]) > Number(line.returned)
  const isReady = !goods.lines.some(isWrong)
  const save = () => { if (isReady) onSave(goods.lines.map((line) => ({ returnLineId: line.id, restocked: amounts[line.id] }))) }
  const onKeyDown = useDialogKeyHandler({ onConfirm: save, onCancel: onClose, disabled: busy || !isReady })

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent onKeyDown={onKeyDown}>
        <DialogHeader>
          <DialogTitle>{t('stock_shipping.returns.dialogTitle', 'Inspect return {number}', { number: goods.number })}</DialogTitle>
          <DialogDescription>{t('stock_shipping.returns.dialogHint', 'Enter the quantity to restock. It returns to its original location, and the remainder is written off.')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {goods.lines.map((line) => (
            <FormField
              key={line.id}
              label={line.name ?? t('stock_shipping.returns.item', 'Item')}
              description={t('stock_shipping.returns.returned', '{count} returned', { count: line.returned })}
              error={isWrong(line) ? t('stock_shipping.returns.range', 'Enter a number from 0 to {count}.', { count: line.returned }) : undefined}
            >
              <Input inputMode="decimal" value={amounts[line.id] ?? ''} onChange={(event) => setAmounts((current) => ({ ...current, [line.id]: event.target.value.trim() }))} />
            </FormField>
          ))}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>{t('stock_shipping.returns.close', 'Close')}</Button>
          <Button type="button" onClick={save} disabled={busy || !isReady}>{t('stock_shipping.returns.save', 'Save')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
