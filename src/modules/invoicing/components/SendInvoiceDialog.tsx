"use client"

import * as React from 'react'
import { Link2 } from 'lucide-react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { useDialogKeyHandler } from '@open-mercato/ui/hooks/useDialogKeyHandler'
import { Button } from '@open-mercato/ui/primitives/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@open-mercato/ui/primitives/dialog'
import { FormField } from '@open-mercato/ui/primitives/form-field'
import { Input } from '@open-mercato/ui/primitives/input'
import { Textarea } from '@open-mercato/ui/primitives/textarea'

type Props = {
  email: string | null
  sharePath: string
  busy: boolean
  onSend: (message: { to: string; message?: string }) => void
  onClose: () => void
}

export function SendInvoiceDialog({ email, sharePath, busy, onSend, onClose }: Props) {
  const t = useT()
  const [to, setTo] = React.useState(email ?? '')
  const [message, setMessage] = React.useState('')
  const isReady = /^\S+@\S+\.\S+$/.test(to.trim())
  const send = () => { if (isReady) onSend({ to: to.trim(), ...(message.trim() ? { message: message.trim() } : {}) }) }
  const onKeyDown = useDialogKeyHandler({ onConfirm: send, onCancel: onClose, disabled: busy || !isReady })

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${sharePath}`)
      flash(t('invoicing.send.copied', 'Link copied. Anyone with the link can see this invoice.'), 'success')
    } catch {
      flash(t('invoicing.send.copyFailed', 'We could not copy the link. Your browser may be blocking it.'), 'error')
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent onKeyDown={onKeyDown}>
        <DialogHeader>
          <DialogTitle>{t('invoicing.send.title', 'Send invoice')}</DialogTitle>
          <DialogDescription>{t('invoicing.send.hint', 'Your customer gets an email with a link to the invoice. They can view it, print it or save it as a PDF.')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <FormField label={t('invoicing.send.to', 'Email address')} required>
            <Input type="email" autoComplete="email" value={to} onChange={(event) => setTo(event.target.value)} maxLength={320} />
          </FormField>
          <FormField label={t('invoicing.send.message', 'Message')} description={t('invoicing.send.messageHint', 'Optional. It appears above the invoice total.')}>
            <Textarea value={message} onChange={(event) => setMessage(event.target.value)} maxLength={2000} rows={4} />
          </FormField>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" className="sm:mr-auto" onClick={() => { void copyLink() }}>
            <Link2 aria-hidden="true" />
            {t('invoicing.send.copy', 'Copy link')}
          </Button>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>{t('invoicing.actions.close', 'Close')}</Button>
          <Button type="button" onClick={send} disabled={busy || !isReady}>{t('invoicing.send.button', 'Send')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
