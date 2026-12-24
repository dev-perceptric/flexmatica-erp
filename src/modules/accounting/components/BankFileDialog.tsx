"use client"

import * as React from 'react'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import { useDialogKeyHandler } from '@open-mercato/ui/hooks/useDialogKeyHandler'
import { Alert, AlertDescription } from '@open-mercato/ui/primitives/alert'
import { Button } from '@open-mercato/ui/primitives/button'
import { CheckboxField } from '@open-mercato/ui/primitives/checkbox-field'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@open-mercato/ui/primitives/dialog'
import { FileUploadArea } from '@open-mercato/ui/primitives/file-upload'
import { FormField } from '@open-mercato/ui/primitives/form-field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@open-mercato/ui/primitives/select'
import { formatDay, formatMoney, formatQuantity } from '../../../lib/format'
import { decodeFile, linesOf, readBankFile, type DateOrder, type Mapping, type Sheet, type Statement } from '../lib/bankFile'
import { MAX_BANK_LINES, type BankAccount } from '../types'
import { useBooksActions } from './useBooks'

const ACCEPT = '.csv,.txt,.tsv,.ofx,.qfx'
const MAX_BYTES = 10 * 1024 * 1024
const PREVIEW = 5
const NONE = 'none'

/** Americans write the month first. It only matters for files where every day is 12 or lower. */
const usualOrder = (): DateOrder => (/^en(-US|-PH)?$/.test(navigator.language) ? 'mdy' : 'dmy')

/** Reads a bank file in the browser, shows what it found, and adds the lines after a look. */
export function BankFileDialog({ bank, onClose }: { bank: BankAccount; onClose: () => void }) {
  const t = useT()
  const locale = useLocale()
  const { busy, send } = useBooksActions()
  const [file, setFile] = React.useState<Sheet | Statement | null>(null)
  const [mapping, setMapping] = React.useState<Mapping | null>(null)
  const [problem, setProblem] = React.useState<string | null>(null)

  const open = async ([chosen]: File[]) => {
    if (!chosen) return
    const found = readBankFile(decodeFile(await chosen.arrayBuffer()), usualOrder())
    setFile(found)
    setMapping(found?.kind === 'sheet' ? found.mapping : null)
    setProblem(found ? null : t('accounting.file.unreadable', 'We could not find transactions in this file. Please try your bank’s CSV, OFX or QFX export.'))
  }
  const { lines, skipped } = React.useMemo(() => (file?.kind === 'statement' ? { lines: file.lines, skipped: 0 } : file && mapping ? linesOf(file, mapping) : { lines: [], skipped: 0 }), [file, mapping])
  const isTooLong = lines.length > MAX_BANK_LINES
  const isReady = lines.length > 0 && !isTooLong
  const save = async () => {
    if (!isReady) return
    if (await send({ method: 'POST', url: '/api/accounting/bank', body: { accountId: bank.id, lines }, resourceKind: 'accounting.account' }, t('accounting.file.done', 'Statement imported.'))) onClose()
  }
  const onKeyDown = useDialogKeyHandler({ onConfirm: () => { void save() }, onCancel: onClose, disabled: busy || !isReady })
  const count = (value: number) => formatQuantity(String(value), locale)

  return (
    <Dialog open onOpenChange={(isOpen) => { if (!isOpen) onClose() }}>
      <DialogContent onKeyDown={onKeyDown}>
        <DialogHeader>
          <DialogTitle>{t('accounting.file.title', 'Import bank statement')}</DialogTitle>
          <DialogDescription>{t('accounting.file.hint', 'Duplicate transactions are skipped, so statement periods can overlap.')}</DialogDescription>
        </DialogHeader>
        {file ? (
          <div className="space-y-4">
            {file.kind === 'sheet' && mapping ? <Columns sheet={file} mapping={mapping} onChange={setMapping} /> : null}
            {lines.length ? (
              <div className="space-y-2">
                <p className="text-sm font-medium">{t('accounting.file.found', 'Transactions found: {count}. Please review the first ones.', { count: count(lines.length) })}</p>
                <ul className="divide-y rounded-md border text-sm">
                  {lines.slice(0, PREVIEW).map((line, index) => (
                    <li key={index} className="flex items-start justify-between gap-4 px-3 py-2">
                      <span className="min-w-0"><span className="block break-words">{line.description || line.reference || '—'}</span><span className="text-muted-foreground">{formatDay(line.day, locale)}</span></span>
                      <span className="whitespace-nowrap tabular-nums">{formatMoney(line.amount, bank.currency, locale)}</span>
                    </li>
                  ))}
                </ul>
                {skipped ? <p className="text-sm text-muted-foreground">{t('accounting.file.skipped', 'Rows skipped because the date or amount is missing: {count}', { count: count(skipped) })}</p> : null}
              </div>
            ) : <Alert variant="warning"><AlertDescription>{t('accounting.file.nothing', 'No transactions found with these columns. Please choose others.')}</AlertDescription></Alert>}
            {isTooLong ? <Alert variant="warning"><AlertDescription>{t('accounting.file.tooLong', 'A file can contain up to {count} transactions. Please download a shorter period.', { count: count(MAX_BANK_LINES) })}</AlertDescription></Alert> : null}
            <Button type="button" variant="outline" size="sm" onClick={() => setFile(null)}>{t('accounting.file.other', 'Choose another file')}</Button>
          </div>
        ) : (
          <div className="space-y-4">
            <FileUploadArea
              className="w-full"
              accept={ACCEPT}
              multiple={false}
              maxSizeBytes={MAX_BYTES}
              onFilesSelected={(files) => { void open(files) }}
              heading={t('accounting.file.choose', 'Choose a file, or drop it here')}
              description={t('accounting.file.kinds', 'CSV, OFX or QFX, up to 10 MB')}
              browseLabel={t('accounting.file.browse', 'Choose file')}
            />
            {problem ? <Alert variant="warning"><AlertDescription>{problem}</AlertDescription></Alert> : null}
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>{t('app.actions.close', 'Close')}</Button>
          <Button type="button" onClick={() => { void save() }} disabled={busy || !isReady}>{t('accounting.file.add', 'Import transactions')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Columns({ sheet, mapping, onChange }: { sheet: Sheet; mapping: Mapping; onChange: (mapping: Mapping) => void }) {
  const t = useT()
  const isSplit = mapping.amount === null
  // A column without a name is shown with its first value, so people still recognize it.
  const names = sheet.headers.map((header, index) => header || sheet.rows.find((row) => row[index])?.[index]?.slice(0, 40) || t('accounting.file.column', 'Column {number}', { number: index + 1 }))
  const column = (label: string, value: number | null, set: (index: number | null) => void, optional = false) => (
    <FormField label={label}>
      <Select value={value === null ? NONE : String(value)} onValueChange={(next) => set(next === NONE ? null : Number(next))}>
        <SelectTrigger aria-label={label}><SelectValue /></SelectTrigger>
        <SelectContent>
          {optional || value === null ? <SelectItem value={NONE}>{t('accounting.file.noColumn', 'None')}</SelectItem> : null}
          {names.map((name, index) => <SelectItem key={index} value={String(index)}>{name}</SelectItem>)}
        </SelectContent>
      </Select>
    </FormField>
  )
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        {column(t('accounting.fields.day', 'Date'), mapping.day, (index) => onChange({ ...mapping, day: index ?? mapping.day }))}
        <FormField label={t('accounting.file.dateOrder', 'Date format')}>
          <Select value={mapping.dateOrder} onValueChange={(dateOrder) => onChange({ ...mapping, dateOrder: dateOrder as DateOrder })}>
            <SelectTrigger aria-label={t('accounting.file.dateOrder', 'Date format')}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="dmy">{t('accounting.file.dmy', 'day, month, year')}</SelectItem>
              <SelectItem value="mdy">{t('accounting.file.mdy', 'month, day, year')}</SelectItem>
              <SelectItem value="ymd">{t('accounting.file.ymd', 'year, month, day')}</SelectItem>
            </SelectContent>
          </Select>
        </FormField>
        {isSplit ? (
          <>
            {column(t('accounting.file.moneyIn', 'Deposits'), mapping.moneyIn, (moneyIn) => onChange({ ...mapping, moneyIn }))}
            {column(t('accounting.file.moneyOut', 'Withdrawals'), mapping.moneyOut, (moneyOut) => onChange({ ...mapping, moneyOut }))}
          </>
        ) : column(t('accounting.fields.amount', 'Amount'), mapping.amount, (amount) => onChange({ ...mapping, amount: amount ?? mapping.amount }))}
        {column(t('accounting.fields.description', 'Description'), mapping.description[0] ?? null, (index) => onChange({ ...mapping, description: index === null ? [] : [index, ...mapping.description.slice(1).filter((entry) => entry !== index)] }), true)}
      </div>
      <CheckboxField
        label={t('accounting.file.split', 'Deposits and withdrawals are in separate columns')}
        checked={isSplit}
        onCheckedChange={(on) => onChange(on ? { ...mapping, amount: null, moneyIn: mapping.amount, moneyOut: null } : { ...mapping, amount: mapping.moneyIn ?? mapping.moneyOut ?? 0, moneyIn: null, moneyOut: null })}
      />
      <CheckboxField label={t('accounting.file.flip', 'Invert signs')} description={t('accounting.file.flipHint', 'For statements that show withdrawals as positive amounts, such as many credit card exports.')} checked={mapping.flip} onCheckedChange={(on) => onChange({ ...mapping, flip: Boolean(on) })} />
    </div>
  )
}
