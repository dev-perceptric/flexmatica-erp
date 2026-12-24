"use client"

import * as React from 'react'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import { useDialogKeyHandler } from '@open-mercato/ui/hooks/useDialogKeyHandler'
import { ErrorMessage, LoadingMessage } from '@open-mercato/ui/backend/detail'
import { Alert, AlertDescription } from '@open-mercato/ui/primitives/alert'
import { Button } from '@open-mercato/ui/primitives/button'
import { DatePicker } from '@open-mercato/ui/primitives/date-picker'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@open-mercato/ui/primitives/dialog'
import { FormField } from '@open-mercato/ui/primitives/form-field'
import { Input } from '@open-mercato/ui/primitives/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@open-mercato/ui/primitives/select'
import { Textarea } from '@open-mercato/ui/primitives/textarea'
import { formatQuantity, fromDay, toDay } from '../../../lib/format'
import { minus } from '../../../lib/amounts'
import type { Order, OrderLine, ReceivingNeeds } from '../types'
import { isNumber, tidy, typed } from './lines'
import { usePurchasingRecord } from './usePurchasing'

type Entry = { quantity: string; lotNumber: string; expiresOn: string | null; serials: string }
export type ReceiptBody = {
  orderId: string
  warehouseId: string
  locationId: string
  note: string
  lines: Array<{ orderLineId: string; quantity: string; lotNumber?: string; expiresOn?: string | null; serialNumbers?: string[] }>
}
type Props = { order: Order; busy: boolean; onSave: (receipt: ReceiptBody) => void; onClose: () => void }

const EMPTY: Entry = { quantity: '0', lotNumber: '', expiresOn: null, serials: '' }
const serialsOf = (text: string): string[] => text.split(/[\n,;]+/).map((serial) => serial.trim()).filter(Boolean)
const openOf = (line: OrderLine): string => tidy(minus(line.quantity, line.received))

export function ReceiveDialog({ order, busy, onSave, onClose }: Props) {
  const t = useT()
  const locale = useLocale()
  const { data: needs, isLoading, error } = usePurchasingRecord<ReceivingNeeds>(`orders/${order.id}/receiving`)
  const lines = order.lines.filter((line) => line.variantId && Number(openOf(line)) > 0)
  const [entries, setEntries] = React.useState<Record<string, Entry>>(() => Object.fromEntries(lines.map((line) => [line.id, { ...EMPTY, quantity: openOf(line) }])))
  const [chosen, setChosen] = React.useState<{ warehouseId: string; locationId: string } | null>(null)
  const [note, setNote] = React.useState('')

  // Starts on the shelf the first product is kept on now, else on the first shelf of the main warehouse.
  const usual = lines.map((line) => needs?.usual[line.variantId as string]).find(Boolean)
  const first = needs?.places.find((place) => place.isPrimary && place.locations.length) ?? needs?.places.find((place) => place.locations.length)
  const place = chosen ?? usual ?? (first ? { warehouseId: first.warehouseId, locationId: first.locations[0].id } : null)
  const warehouse = needs?.places.find((entry) => entry.warehouseId === place?.warehouseId)

  const trackingOf = (line: OrderLine) => needs?.tracking[line.variantId as string]
  const problemOf = (line: OrderLine): string | null => {
    const entry = entries[line.id] ?? EMPTY
    if (!isNumber(entry.quantity, 4) || Number(entry.quantity) > Number(openOf(line))) return t('purchasing.receive.range', 'Enter a number from 0 to {count}.', { count: openOf(line) })
    if (Number(entry.quantity) === 0) return null
    const tracking = trackingOf(line)
    if (tracking?.lot && !entry.lotNumber.trim()) return t('purchasing.receive.lotMissing', 'Enter the lot number.')
    if (tracking?.expiry && !entry.expiresOn) return t('purchasing.receive.expiryMissing', 'Enter the expiration date.')
    if (tracking?.serial && serialsOf(entry.serials).length !== Number(entry.quantity)) return t('purchasing.receive.serialsMissing', 'Enter {count} serial numbers.', { count: entry.quantity })
    return null
  }
  const received = lines.filter((line) => Number(entries[line.id]?.quantity) > 0)
  const isReady = Boolean(place && received.length) && !lines.some(problemOf)
  const set = (id: string, change: Partial<Entry>) => setEntries((current) => ({ ...current, [id]: { ...(current[id] ?? EMPTY), ...change } }))

  const save = () => {
    if (!isReady || !place) return
    onSave({
      orderId: order.id,
      ...place,
      note,
      lines: received.map((line) => {
        const entry = entries[line.id]
        const tracking = trackingOf(line)
        return {
          orderLineId: line.id,
          quantity: entry.quantity,
          ...(tracking?.lot ? { lotNumber: entry.lotNumber.trim() } : {}),
          ...(tracking?.expiry ? { expiresOn: entry.expiresOn } : {}),
          ...(tracking?.serial ? { serialNumbers: serialsOf(entry.serials) } : {}),
        }
      }),
    })
  }
  const onKeyDown = useDialogKeyHandler({ onConfirm: save, onCancel: onClose, disabled: busy || !isReady })

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent onKeyDown={onKeyDown} className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('purchasing.receive.title', 'Receive goods for {number}', { number: order.number })}</DialogTitle>
          <DialogDescription>{t('purchasing.receive.hint', 'Enter the received quantities and their location. Inventory and unit costs are updated when you save.')}</DialogDescription>
        </DialogHeader>
        {isLoading ? <LoadingMessage label={t('purchasing.receive.loading', 'Loading locations…')} /> : null}
        {error ? <ErrorMessage label={t('purchasing.receive.loadError', 'We could not load your warehouses.')} /> : null}
        {needs && !place ? <Alert variant="warning"><AlertDescription>{t('purchasing.receive.noPlace', 'Set up a warehouse with at least one location first, under Inventory.')}</AlertDescription></Alert> : null}
        {needs && place ? (
          <div className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label={t('purchasing.fields.warehouse', 'Warehouse')}>
                <Select
                  value={place.warehouseId}
                  onValueChange={(warehouseId) => {
                    const next = needs.places.find((entry) => entry.warehouseId === warehouseId)
                    if (next?.locations.length) setChosen({ warehouseId, locationId: next.locations[0].id })
                  }}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{needs.places.filter((entry) => entry.locations.length).map((entry) => <SelectItem key={entry.warehouseId} value={entry.warehouseId}>{entry.warehouse}</SelectItem>)}</SelectContent>
                </Select>
              </FormField>
              <FormField label={t('purchasing.fields.location', 'Location')}>
                <Select value={place.locationId} onValueChange={(locationId) => setChosen({ warehouseId: place.warehouseId, locationId })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{(warehouse?.locations ?? []).map((location) => <SelectItem key={location.id} value={location.id}>{location.code}</SelectItem>)}</SelectContent>
                </Select>
              </FormField>
            </div>
            {lines.map((line) => {
              const entry = entries[line.id] ?? EMPTY
              const tracking = trackingOf(line)
              return (
                <div key={line.id} className="space-y-3 border-t pt-4">
                  <FormField
                    label={line.name}
                    description={t('purchasing.receive.open', '{count} outstanding', { count: formatQuantity(openOf(line), locale) })}
                    error={problemOf(line) ?? undefined}
                  >
                    <Input inputMode="decimal" value={entry.quantity} onChange={(event) => set(line.id, { quantity: typed(event.target.value) })} />
                  </FormField>
                  {Number(entry.quantity) > 0 && (tracking?.lot || tracking?.expiry || tracking?.serial) ? (
                    <div className="grid gap-4 sm:grid-cols-2">
                      {tracking.lot ? <FormField label={t('purchasing.fields.lotNumber', 'Lot number')}><Input value={entry.lotNumber} maxLength={120} onChange={(event) => set(line.id, { lotNumber: event.target.value })} /></FormField> : null}
                      {tracking.expiry ? <FormField label={t('purchasing.fields.expiresOn', 'Expiration date')}><DatePicker value={fromDay(entry.expiresOn)} onChange={(date) => set(line.id, { expiresOn: date ? toDay(date) : null })} footer="none" /></FormField> : null}
                      {tracking.serial ? (
                        <FormField className="sm:col-span-2" label={t('purchasing.fields.serialNumbers', 'Serial numbers')} description={t('purchasing.receive.serialsHint', 'One on each line.')}>
                          <Textarea rows={4} value={entry.serials} onChange={(event) => set(line.id, { serials: event.target.value })} />
                        </FormField>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              )
            })}
            <FormField label={t('purchasing.fields.note', 'Note')}><Textarea rows={2} maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)} /></FormField>
          </div>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>{t('app.actions.close', 'Close')}</Button>
          <Button type="button" onClick={save} disabled={busy || !isReady}>{t('purchasing.receive.button', 'Receive goods')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
