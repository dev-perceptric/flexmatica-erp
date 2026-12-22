"use client"

import * as React from 'react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { useDialogKeyHandler } from '@open-mercato/ui/hooks/useDialogKeyHandler'
import { Button } from '@open-mercato/ui/primitives/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@open-mercato/ui/primitives/dialog'
import { FormField } from '@open-mercato/ui/primitives/form-field'
import { Textarea } from '@open-mercato/ui/primitives/textarea'

type Props = { amount: string; invoiceNumber: string; busy: boolean; onCreate: (note: string) => void; onClose: () => void }

export function CreateCreditNoteDialog({ amount, invoiceNumber, busy, onCreate, onClose }: Props) {
  const t = useT()
  const [note, setNote] = React.useState('')
  const create = () => onCreate(note.trim())
  const onKeyDown = useDialogKeyHandler({ onConfirm: create, onCancel: onClose, disabled: busy })
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent onKeyDown={onKeyDown}>
        <DialogHeader>
          <DialogTitle>{t('invoicing.creditNote.createTitle', 'Create a credit note for {amount}?', { amount })}</DialogTitle>
          <DialogDescription>{t('invoicing.creditNote.createHint', 'It takes this amount off invoice {number}, so the invoice matches the order again.', { number: invoiceNumber })}</DialogDescription>
        </DialogHeader>
        <FormField label={t('invoicing.fields.note', 'Note to the customer')} description={t('invoicing.creditNote.noteHint', 'Optional. Printed at the bottom of the credit note.')}>
          <Textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={2000} rows={3} />
        </FormField>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>{t('invoicing.actions.close', 'Close')}</Button>
          <Button type="button" onClick={create} disabled={busy}>{t('invoicing.creditNote.create', 'Create credit note')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
