"use client"

import * as React from 'react'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import { decimalToString, isZeroDecimal, negateDecimal, sumDecimals } from '@open-mercato/shared/lib/decimal'
import { useDialogKeyHandler } from '@open-mercato/ui/hooks/useDialogKeyHandler'
import { Button } from '@open-mercato/ui/primitives/button'
import { CheckboxField } from '@open-mercato/ui/primitives/checkbox-field'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@open-mercato/ui/primitives/dialog'
import { FormField } from '@open-mercato/ui/primitives/form-field'
import { Input } from '@open-mercato/ui/primitives/input'
import { formatDay } from '../../../lib/format'
import type { AccountList, BankCandidate, BankLine } from '../types'
import { AccountSelect } from './AccountSelect'
import { Started } from './Started'
import { useBooks } from './useBooks'
import { aboutEntry } from './words'

type Props = { line: BankLine; mode: 'match' | 'record'; money: (amount: string) => string; busy: boolean; onSave: (body: Record<string, unknown>) => Promise<void>; onClose: () => void }

/** Finds the entries one bank line paid for, or adds an entry for a line the books don't know, like a bank fee. */
export function MatchDialog({ line, mode, money, busy, onSave, onClose }: Props) {
  const t = useT()
  const locale = useLocale()
  const [chosen, setChosen] = React.useState<BankCandidate[]>([])
  const [accountId, setAccountId] = React.useState<string | null>(null)
  const [description, setDescription] = React.useState(line.description.slice(0, 200))
  const rest = sumDecimals([line.amount, ...chosen.map((candidate) => negateDecimal(candidate.amount))])
  const isReady = mode === 'match' ? chosen.length > 0 && isZeroDecimal(rest) : Boolean(accountId)
  const save = () => {
    if (isReady) void onSave(mode === 'match' ? { action: 'match', entryLineIds: chosen.map((candidate) => candidate.id) } : { action: 'record', accountId, description: description.trim() || null })
  }
  const onKeyDown = useDialogKeyHandler({ onConfirm: save, onCancel: onClose, disabled: busy || !isReady })

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent onKeyDown={onKeyDown}>
        <DialogHeader>
          <DialogTitle>{mode === 'match' ? t('accounting.match.title', 'Match to journal entries') : t('accounting.record.title', 'Post bank transaction')}</DialogTitle>
          <DialogDescription>{`${line.description} · ${formatDay(line.day, locale)} · ${money(line.amount)}`}</DialogDescription>
        </DialogHeader>
        {mode === 'match' ? (
          <>
            <Candidates line={line} chosen={chosen} money={money} onChange={setChosen} />
            <p className="text-sm" aria-live="polite">
              {isZeroDecimal(rest) && chosen.length ? t('accounting.match.fits', 'The selected entries equal the transaction amount.') : t('accounting.match.left', 'Unreconciled difference: {amount}', { amount: money(decimalToString(rest)) })}
            </p>
          </>
        ) : (
          <div className="space-y-4">
            <FormField label={t('accounting.record.account', 'Offset account')} description={t('accounting.record.hint', 'For example, bank fees. Record invoice and bill payments on the document itself, so its status changes to paid.')}>
              <RecordAccounts value={accountId} onChange={setAccountId} />
            </FormField>
            <FormField label={t('accounting.fields.description', 'Description')}><Input value={description} maxLength={500} onChange={(event) => setDescription(event.target.value)} /></FormField>
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>{t('app.actions.close', 'Close')}</Button>
          <Button type="button" onClick={save} disabled={busy || !isReady}>{mode === 'match' ? t('accounting.match.action', 'Reconcile') : t('accounting.bank.record', 'Post entry')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function RecordAccounts({ value, onChange }: { value: string | null; onChange: (id: string) => void }) {
  const t = useT()
  const accounts = useBooks<AccountList>('accounts')
  return <AccountSelect choices={(accounts.data?.items ?? []).filter((account) => !account.currency)} value={value} onChange={onChange} label={t('accounting.record.account', 'Offset account')} disabled={!accounts.data} />
}

function Candidates({ line, chosen, money, onChange }: { line: BankLine; chosen: BankCandidate[]; money: Props['money']; onChange: (chosen: BankCandidate[]) => void }) {
  const t = useT()
  const locale = useLocale()
  const [search, setSearch] = React.useState('')
  const wanted = React.useDeferredValue(search.trim())
  const found = useBooks<{ items: BankCandidate[] }>(`bank/lines/${line.id}${wanted ? `?${new URLSearchParams({ search: wanted })}` : ''}`)
  const isChosen = (candidate: BankCandidate) => chosen.some((entry) => entry.id === candidate.id)
  return (
    <div className="space-y-3">
      <Input type="search" value={search} aria-label={t('accounting.match.search', 'Search by document or description')} placeholder={t('accounting.match.search', 'Search by document or description')} onChange={(event) => setSearch(event.target.value)} />
      <Started from={found}>
        {({ items }) => {
          const shown = [...chosen, ...items.filter((candidate) => !isChosen(candidate))]
          if (!shown.length) return <p className="text-sm text-muted-foreground">{t('accounting.match.none', 'No matching entries. The payment may not be recorded yet.')}</p>
          return (
            <ul className="max-h-72 space-y-3 overflow-y-auto">
              {shown.map((candidate) => (
                <li key={candidate.id} className="flex items-start justify-between gap-4 text-sm">
                  <CheckboxField label={aboutEntry(t, candidate)} description={formatDay(candidate.day, locale)} checked={isChosen(candidate)} onCheckedChange={(on) => onChange(on ? [...chosen, candidate] : chosen.filter((entry) => entry.id !== candidate.id))} />
                  <span className="whitespace-nowrap tabular-nums">{money(candidate.amount)}</span>
                </li>
              ))}
            </ul>
          )
        }}
      </Started>
    </div>
  )
}
