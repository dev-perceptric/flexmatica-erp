"use client"

import * as React from 'react'
import Link from 'next/link'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import { FormHeader } from '@open-mercato/ui/backend/forms'
import { useDialogKeyHandler } from '@open-mercato/ui/hooks/useDialogKeyHandler'
import { Button } from '@open-mercato/ui/primitives/button'
import { DatePicker } from '@open-mercato/ui/primitives/date-picker'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@open-mercato/ui/primitives/dialog'
import { FormField } from '@open-mercato/ui/primitives/form-field'
import { Facts, Section } from '../../../components/records/Facts'
import { formatDay, formatMoney, formatQuantity, fromDay, toDay } from '../../../lib/format'
import type { EntryView } from '../types'
import { EntryBadge } from './JournalTable'
import { Started } from './Started'
import { useBooks, useBooksActions, useMay } from './useBooks'
import { aboutEntry, kindName } from './words'

const LIST = '/backend/accounting/journal'
const link = 'underline underline-offset-4'

export default function EntryDetail({ id }: { id: string }) {
  const view = useBooks<EntryView>(`entries/${encodeURIComponent(id)}`)
  return <Started from={view}>{(data) => <Entry view={data} />}</Started>
}

function Entry({ view: { entry, currency } }: { view: EntryView }) {
  const t = useT()
  const locale = useLocale()
  const may = useMay()
  const { busy, send } = useBooksActions()
  const [isReversing, setReversing] = React.useState(false)
  const money = (amount: string) => (Number(amount) ? formatMoney(amount, currency, locale) : '')
  const title = t('accounting.entries.one', 'Journal entry {number}', { number: entry.number })
  const reverse = async (day: string) => {
    const saved = await send({ method: 'POST', url: `/api/accounting/entries/${entry.id}/reverse`, body: { day }, resourceKind: 'accounting.entry' }, t('accounting.entries.reverseDone', 'Entry reversed.'))
    if (saved) setReversing(false)
  }

  return (
    <div className="space-y-6">
      <FormHeader
        mode="detail"
        backHref={LIST}
        backLabel={t('accounting.entries.back', 'Back to journal entries')}
        entityTypeLabel={kindName(t, entry.kind)}
        title={title}
        statusBadge={<EntryBadge entry={entry} />}
        actionsContent={entry.canReverse && may('post') ? <Button type="button" variant="outline" onClick={() => setReversing(true)}>{t('accounting.entries.reverse', 'Reverse entry')}</Button> : undefined}
      />
      <Section title={aboutEntry(t, entry)}>
        <Facts
          items={[
            { label: t('accounting.fields.day', 'Date'), value: formatDay(entry.day, locale) },
            ...(entry.documentDay ? [{ label: t('accounting.fields.documentDay', 'Document date'), value: formatDay(entry.documentDay, locale) }] : []),
            ...(entry.href ? [{ label: t('accounting.fields.document', 'Document'), value: <Link href={entry.href} className={link}>{entry.documentNumber ?? kindName(t, entry.kind)}</Link> }] : entry.documentNumber ? [{ label: t('accounting.fields.document', 'Document'), value: entry.documentNumber }] : []),
            { label: t('accounting.fields.addedBy', 'Created by'), value: entry.postedBy ?? 'Flexmatica' },
            ...(entry.reverses ? [{ label: t('accounting.entries.reverses', 'Reversal of'), value: <Link href={`${LIST}/${entry.reverses.id}`} className={link}>{t('accounting.entries.one', 'Journal entry {number}', { number: entry.reverses.number })}</Link> }] : []),
            ...(entry.reversedBy ? [{ label: t('accounting.entries.reversedBy', 'Reversed by'), value: <Link href={`${LIST}/${entry.reversedBy.id}`} className={link}>{t('accounting.entries.one', 'Journal entry {number}', { number: entry.reversedBy.number })}</Link> }] : []),
          ]}
        />
        {entry.documentDay ? <p className="text-sm text-muted-foreground">{t('accounting.entries.movedHint', 'The period of the source document was closed, so this was posted to the next open period.')}</p> : null}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">{title}</caption>
            <thead>
              <tr className="border-b text-left text-muted-foreground">
                <th scope="col" className="py-2 pr-4 font-medium">{t('accounting.fields.account', 'Account')}</th>
                <th scope="col" className="py-2 pr-4 text-right font-medium">{t('accounting.fields.debit', 'Debit')}</th>
                <th scope="col" className="py-2 text-right font-medium">{t('accounting.fields.credit', 'Credit')}</th>
              </tr>
            </thead>
            <tbody>
              {entry.lines.map((line) => (
                <tr key={line.id} className="border-b align-top">
                  <td className="py-3 pr-4">
                    <Link href={`/backend/accounting/accounts/${line.accountId}`} className="underline-offset-4 hover:underline">{`${line.accountNumber} ${line.accountName}`}</Link>
                    {line.foreign ? <p className="text-xs text-muted-foreground">{t('accounting.entries.foreign', '{amount} at an exchange rate of {rate}', { amount: formatMoney(line.foreign.amount, line.foreign.currency, locale), rate: formatQuantity(line.foreign.rate, locale) })}</p> : null}
                  </td>
                  <td className="whitespace-nowrap py-3 pr-4 text-right tabular-nums">{money(line.debit)}</td>
                  <td className="whitespace-nowrap py-3 text-right tabular-nums">{money(line.credit)}</td>
                </tr>
              ))}
              <tr className="font-medium">
                <th scope="row" className="py-3 pr-4 text-left font-medium">{t('accounting.fields.total', 'Total')}</th>
                <td className="whitespace-nowrap py-3 pr-4 text-right tabular-nums">{money(entry.amount)}</td>
                <td className="whitespace-nowrap py-3 text-right tabular-nums">{money(entry.amount)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        {entry.kind ? <p className="text-sm text-muted-foreground">{t('accounting.entries.follows', 'This entry was posted automatically from its source document. To change it, change the document.')}</p> : null}
      </Section>
      {isReversing ? <ReverseDialog title={title} from={entry.day} busy={busy} onSave={reverse} onClose={() => setReversing(false)} /> : null}
    </div>
  )
}

function ReverseDialog({ title, from, busy, onSave, onClose }: { title: string; from: string; busy: boolean; onSave: (day: string) => void; onClose: () => void }) {
  const t = useT()
  const [day, setDay] = React.useState(from)
  const save = () => onSave(day)
  const onKeyDown = useDialogKeyHandler({ onConfirm: save, onCancel: onClose, disabled: busy })
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent onKeyDown={onKeyDown}>
        <DialogHeader>
          <DialogTitle>{t('accounting.entries.reverseTitle', 'Reverse {entry}?', { entry: title })}</DialogTitle>
          <DialogDescription>{t('accounting.entries.reverseHint', 'This posts an offsetting entry, so the net effect is zero. Both entries stay in the journal.')}</DialogDescription>
        </DialogHeader>
        <FormField label={t('accounting.fields.reverseDay', 'Reversal date')}>
          <DatePicker value={fromDay(day)} minDate={fromDay(from) ?? undefined} onChange={(next) => { if (next) setDay(toDay(next)) }} footer="none" />
        </FormField>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>{t('app.actions.close', 'Close')}</Button>
          <Button type="button" onClick={save} disabled={busy}>{t('accounting.entries.reverse', 'Reverse entry')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
