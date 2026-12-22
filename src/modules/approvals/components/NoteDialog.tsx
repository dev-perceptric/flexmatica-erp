"use client"

import * as React from 'react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { useDialogKeyHandler } from '@open-mercato/ui/hooks/useDialogKeyHandler'
import { Button } from '@open-mercato/ui/primitives/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@open-mercato/ui/primitives/dialog'
import { FormField } from '@open-mercato/ui/primitives/form-field'
import { Textarea } from '@open-mercato/ui/primitives/textarea'

type Props = {
  title: string
  description: string
  label: string
  confirmText: string
  destructive?: boolean
  busy: boolean
  onSave: (text: string) => void
  onClose: () => void
}

/** Asks for a few words before a request is sent or declined. Leaving it empty is fine. */
export function NoteDialog({ title, description, label, confirmText, destructive = false, busy, onSave, onClose }: Props) {
  const t = useT()
  const [text, setText] = React.useState('')
  const onKeyDown = useDialogKeyHandler({ onConfirm: () => onSave(text), onCancel: onClose, disabled: busy })
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent onKeyDown={onKeyDown}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <FormField label={label}><Textarea value={text} maxLength={1000} rows={3} onChange={(event) => setText(event.target.value)} /></FormField>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>{t('app.actions.close', 'Close')}</Button>
          <Button type="button" variant={destructive ? 'destructive' : 'default'} onClick={() => onSave(text)} disabled={busy}>{confirmText}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

type Common = Pick<Props, 'busy' | 'onSave' | 'onClose'> & { number?: string }

export function DeclineDialog({ number, ...rest }: Common) {
  const t = useT()
  return (
    <NoteDialog
      title={number ? t('approvals.decline.titleFor', 'Decline {number}?', { number }) : t('approvals.decline.title', 'Decline this order?')}
      description={t('approvals.decline.hint', 'The order stays as it is. The person who asked can change it and ask again.')}
      label={t('approvals.decline.reason', 'Reason (optional)')}
      confirmText={t('approvals.actions.decline', 'Decline')}
      destructive
      {...rest}
    />
  )
}
