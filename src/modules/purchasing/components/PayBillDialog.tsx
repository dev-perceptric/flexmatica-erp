"use client"

import * as React from 'react'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import { useDialogKeyHandler } from '@open-mercato/ui/hooks/useDialogKeyHandler'
import { Button } from '@open-mercato/ui/primitives/button'
import { DatePicker } from '@open-mercato/ui/primitives/date-picker'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@open-mercato/ui/primitives/dialog'
import { FormField } from '@open-mercato/ui/primitives/form-field'
import { Input } from '@open-mercato/ui/primitives/input'
import { formatMoney, payableAmount, toDay } from '../../../lib/format'
import type { BillView } from '../types'
import { isNumber, typed } from './lines'

export type PaymentBody = { amount: string; paidOn: string; reference: string }
type Props = { bill: BillView; paymentDetails: string | null; busy: boolean; onSave: (payment: PaymentBody) => void; onClose: () => void }

export function PayBillDialog({ bill, paymentDetails, busy, onSave, onClose }: Props) {
  const t = useT()
  const locale = useLocale()
  const [amount, setAmount] = React.useState(() => payableAmount(bill.due, bill.currencyCode))
  const [paidOn, setPaidOn] = React.useState<Date>(() => new Date())
  const [reference, setReference] = React.useState('')
  const isWrong = !isNumber(amount, 4) || Number(amount) <= 0 || Number(amount) > Number(bill.due)
  const save = () => { if (!isWrong) onSave({ amount, paidOn: toDay(paidOn), reference }) }
  const onKeyDown = useDialogKeyHandler({ onConfirm: save, onCancel: onClose, disabled: busy || isWrong })

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent onKeyDown={onKeyDown}>
        <DialogHeader>
          <DialogTitle>{t('purchasing.pay.title', 'Record a payment for {number}', { number: bill.number })}</DialogTitle>
          <DialogDescription>{t('purchasing.pay.hint', 'This records the payment only. The transfer to {supplier} is made outside Flexmatica.', { supplier: bill.supplierName })}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {paymentDetails ? (
            <div className="space-y-1 rounded-md bg-muted p-3 text-sm">
              <p className="font-medium">{t('purchasing.fields.paymentDetails', 'Payment details')}</p>
              <p className="whitespace-pre-line text-muted-foreground">{paymentDetails}</p>
            </div>
          ) : null}
          <FormField
            label={t('purchasing.fields.amount', 'Amount')}
            error={isWrong ? t('purchasing.pay.range', 'Enter an amount up to {amount}.', { amount: formatMoney(bill.due, bill.currencyCode, locale) }) : undefined}
          >
            <Input inputMode="decimal" value={amount} onChange={(event) => setAmount(typed(event.target.value))} />
          </FormField>
          <FormField label={t('purchasing.fields.paidOn', 'Payment date')}><DatePicker value={paidOn} onChange={(next) => setPaidOn(next ?? paidOn)} footer="none" /></FormField>
          <FormField label={t('purchasing.fields.reference', 'Reference')} description={t('purchasing.pay.referenceHint', 'For example, the bank transfer reference.')}><Input value={reference} maxLength={200} onChange={(event) => setReference(event.target.value)} /></FormField>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>{t('app.actions.close', 'Close')}</Button>
          <Button type="button" onClick={save} disabled={busy || isWrong}>{t('purchasing.pay.button', 'Record payment')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
