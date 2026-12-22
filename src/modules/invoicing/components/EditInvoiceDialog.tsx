"use client"

import * as React from 'react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { useDialogKeyHandler } from '@open-mercato/ui/hooks/useDialogKeyHandler'
import { Button } from '@open-mercato/ui/primitives/button'
import { DatePicker } from '@open-mercato/ui/primitives/date-picker'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@open-mercato/ui/primitives/dialog'
import { FormField } from '@open-mercato/ui/primitives/form-field'
import { Textarea } from '@open-mercato/ui/primitives/textarea'

export type InvoiceEdits = { dueDate?: string; note: string }

type Props = {
  dueDate: string | null
  note: string | null
  busy: boolean
  onSave: (edits: InvoiceEdits) => void
  onClose: () => void
}

const pad = (value: number) => String(value).padStart(2, '0')
const toLocalDate = (day: string | null) => (day ? new Date(`${day}T00:00:00`) : null)
const toDay = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

export function EditInvoiceDialog({ dueDate, note, busy, onSave, onClose }: Props) {
  const t = useT()
  const [due, setDue] = React.useState(() => toLocalDate(dueDate))
  const [text, setText] = React.useState(note ?? '')
  const save = () => onSave({ ...(due ? { dueDate: toDay(due) } : {}), note: text })
  const onKeyDown = useDialogKeyHandler({ onConfirm: save, onCancel: onClose, disabled: busy })

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent onKeyDown={onKeyDown} aria-describedby={undefined}>
        <DialogHeader><DialogTitle>{t('invoicing.edit.title', 'Edit invoice')}</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <FormField label={t('invoicing.fields.dueDate', 'Due date')}>
            <DatePicker value={due} onChange={(next) => setDue(next ?? due)} footer="none" />
          </FormField>
          <FormField label={t('invoicing.fields.note', 'Note to the customer')} description={t('invoicing.edit.noteHint', 'Printed at the bottom of the invoice.')}>
            <Textarea value={text} onChange={(event) => setText(event.target.value)} maxLength={2000} rows={4} />
          </FormField>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>{t('invoicing.actions.close', 'Close')}</Button>
          <Button type="button" onClick={save} disabled={busy}>{t('invoicing.actions.save', 'Save')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
