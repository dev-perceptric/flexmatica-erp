"use client"

import * as React from 'react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { useDialogKeyHandler } from '@open-mercato/ui/hooks/useDialogKeyHandler'
import { Button } from '@open-mercato/ui/primitives/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@open-mercato/ui/primitives/dialog'
import { FormField } from '@open-mercato/ui/primitives/form-field'
import { Input } from '@open-mercato/ui/primitives/input'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@open-mercato/ui/primitives/select'
import { SECTIONS, type Account, type AccountList, type Section } from '../types'
import { useBooksActions } from './useBooks'
import { sectionName } from './words'

const BANK = '100'

/** Adds an account, or changes the name and number of one. */
export function AccountDialog({ list, account, onClose }: { list: AccountList; account: Account | null; onClose: () => void }) {
  const t = useT()
  const { busy, send } = useBooksActions()
  const [name, setName] = React.useState(account?.name ?? '')
  const [number, setNumber] = React.useState(account?.number ?? '')
  const [typeId, setTypeId] = React.useState(account?.typeId ?? '')
  const [currency, setCurrency] = React.useState(account?.currency ?? '')
  const type = list.types.find((entry) => entry.id === typeId)
  const isReady = Boolean(name.trim() && typeId && (!number || /^\d{3,10}$/.test(number)) && (!currency || /^[A-Z]{3}$/.test(currency)))
  const save = async () => {
    if (!isReady) return
    const saved = await send({
      method: account ? 'PUT' : 'POST',
      url: `/api/accounting/accounts${account ? `/${account.id}` : ''}`,
      body: { name: name.trim(), ...(account ? { number: number || account.number } : { typeId, ...(number ? { number } : {}) }), currency: type?.number === BANK && currency ? currency : null },
      updatedAt: account?.updatedAt,
      resourceKind: 'accounting.account',
    }, account ? t('accounting.accounts.saved', 'Account saved.') : t('accounting.accounts.added', 'Account added.'))
    if (saved) onClose()
  }
  const onKeyDown = useDialogKeyHandler({ onConfirm: () => { void save() }, onCancel: onClose, disabled: busy || !isReady })

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent onKeyDown={onKeyDown}>
        <DialogHeader>
          <DialogTitle>{account ? t('accounting.accounts.edit', 'Edit account') : t('accounting.accounts.add', 'Add account')}</DialogTitle>
          <DialogDescription>{account?.used ? t('accounting.accounts.usedHint', 'This account has postings, so its number can’t change. You can still rename it.') : t('accounting.accounts.addHint', 'For example, a second bank account, or an expense you want to track separately.')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <FormField label={t('accounting.fields.name', 'Name')}><Input value={name} maxLength={200} onChange={(event) => setName(event.target.value)} /></FormField>
          {account ? null : (
            <FormField label={t('accounting.fields.accountKind', 'Account type')} description={t('accounting.accounts.kindHint', 'Determines where the account appears in your financial statements.')}>
              <Select value={typeId} onValueChange={setTypeId}>
                <SelectTrigger aria-label={t('accounting.fields.accountKind', 'Account type')}><SelectValue placeholder={t('accounting.accounts.chooseKind', 'Choose an account type')} /></SelectTrigger>
                <SelectContent>
                  {(Object.keys(SECTIONS) as Section[]).map((section) => (
                    <SelectGroup key={section}>
                      <SelectLabel>{sectionName(t, section)}</SelectLabel>
                      {list.types.filter((entry) => entry.section === section).map((entry) => <SelectItem key={entry.id} value={entry.id}>{entry.name}</SelectItem>)}
                    </SelectGroup>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
          )}
          <FormField label={t('accounting.fields.number', 'Number')} description={account ? undefined : t('accounting.accounts.numberHint', 'Leave empty to use the next available number.')}>
            <Input inputMode="numeric" value={number} maxLength={10} disabled={account?.used} onChange={(event) => setNumber(event.target.value.replace(/\D/g, ''))} />
          </FormField>
          {type?.number === BANK ? (
            <FormField label={t('accounting.fields.currency', 'Currency')} description={t('accounting.accounts.currencyHint', 'Only for an account that is kept in another currency than {currency}, for example EUR.', { currency: list.currency })}>
              <Input value={currency} maxLength={3} disabled={account?.used} onChange={(event) => setCurrency(event.target.value.toUpperCase().replace(/[^A-Z]/g, ''))} />
            </FormField>
          ) : null}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>{t('app.actions.close', 'Close')}</Button>
          <Button type="button" onClick={() => { void save() }} disabled={busy || !isReady}>{t('app.actions.save', 'Save')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
