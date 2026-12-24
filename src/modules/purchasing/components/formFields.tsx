"use client"

import * as React from 'react'
import { useT, type TranslateFn } from '@open-mercato/shared/lib/i18n/context'
import type { CrudCustomFieldRenderProps } from '@open-mercato/ui/backend/CrudForm'
import { LookupSelect } from '@open-mercato/ui/backend/inputs'
import { readApiResultOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { Input } from '@open-mercato/ui/primitives/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@open-mercato/ui/primitives/select'
import type { CurrencyChoices } from '../lib/products'
import type { SupplierList, SupplierSummary } from '../types'
import { tidy, typed, problemOf, type DraftLine } from './lines'

type SupplierFieldProps = Pick<CrudCustomFieldRenderProps, 'value' | 'disabled' | 'setValue'> & {
  /** The supplier already chosen, so its name shows before anything is searched. */
  current?: { id: string; name: string } | null
  onPick: (supplier: SupplierSummary) => void
}

export function SupplierField({ value, disabled, setValue, current, onPick }: SupplierFieldProps) {
  const t = useT()
  const found = React.useRef(new Map<string, SupplierSummary>())
  const find = React.useCallback(async (query: string) => {
    const params = new URLSearchParams({ active: 'true', pageSize: '20', ...(query ? { search: query } : {}) })
    const { items } = await readApiResultOrThrow<SupplierList>(`/api/purchasing/suppliers?${params}`)
    items.forEach((item) => found.current.set(item.id, item))
    const rows = items.map((item) => ({ id: item.id, title: item.name, subtitle: item.contactName }))
    return !query && current && !rows.some((row) => row.id === current.id) ? [{ id: current.id, title: current.name, subtitle: null }, ...rows] : rows
  }, [current])

  return (
    <LookupSelect
      value={typeof value === 'string' && value ? value : null}
      onChange={(next) => {
        setValue(next ?? '')
        const supplier = next ? found.current.get(next) : undefined
        if (supplier) onPick(supplier)
      }}
      fetchItems={find}
      minQuery={0}
      disabled={disabled}
      searchPlaceholder={t('purchasing.suppliers.search', 'Search by name')}
      emptyLabel={t('purchasing.suppliers.noneFound', 'No active supplier found. Add one under Suppliers first.')}
      selectedHintLabel={(id) => (id === current?.id ? current.name : found.current.get(id)?.name ?? '')}
    />
  )
}

/** The newest saved rate, or nothing when someone has to type it. */
export const rateOf = (currencies: CurrencyChoices | undefined, code: string): string => {
  const rate = currencies?.items.find((item) => item.code === code)?.rate
  return rate ? tidy(rate) : ''
}

type CurrencyFieldProps = Pick<CrudCustomFieldRenderProps, 'value' | 'values' | 'disabled' | 'setValue' | 'setFormValue'> & { currencies: CurrencyChoices | undefined }

/** The currency, and its exchange rate when it is not the company's own. */
export function CurrencyField({ value, values, disabled, setValue, setFormValue, currencies }: CurrencyFieldProps) {
  const t = useT()
  const chosen = typeof value === 'string' ? value : ''
  const base = currencies?.base
  const items = currencies?.items ?? []
  const options = chosen && !items.some((item) => item.code === chosen) ? [{ code: chosen, name: chosen, rate: null }, ...items] : items

  return (
    <div className="space-y-3">
      <Select
        value={chosen}
        disabled={disabled}
        onValueChange={(code) => {
          setValue(code)
          setFormValue?.('exchangeRate', rateOf(currencies, code))
        }}
      >
        <SelectTrigger aria-label={t('purchasing.fields.currency', 'Currency')}><SelectValue /></SelectTrigger>
        <SelectContent>{options.map(({ code, name }) => <SelectItem key={code} value={code}>{name === code ? code : `${code} · ${name}`}</SelectItem>)}</SelectContent>
      </Select>
      {base && chosen && chosen !== base ? (
        <label className="block space-y-1 text-sm">
          <span>{t('purchasing.fields.exchangeRate', 'Exchange rate (1 {currency} in {base})', { currency: chosen, base })}</span>
          <Input inputMode="decimal" value={String(values?.exchangeRate ?? '')} disabled={disabled} onChange={(event) => setFormValue?.('exchangeRate', typed(event.target.value))} />
        </label>
      ) : null}
    </div>
  )
}

/** What is wrong with the rows, in words, or null when they can be saved. */
export function linesProblem(t: TranslateFn, lines: DraftLine[]): string | null {
  if (!lines.length) return t('purchasing.lines.none', 'Add at least one line.')
  for (const [index, line] of lines.entries()) {
    const problem = problemOf(line)
    const name = line.name.trim() || t('purchasing.lines.number', 'line {number}', { number: index + 1 })
    if (problem === 'name') return t('purchasing.lines.nameMissing', 'Enter a description for {name}.', { name })
    if (problem === 'quantity') return t('purchasing.lines.quantityWrong', 'Enter a quantity for {name}, for example 12.', { name })
    if (problem === 'unitCost') return t('purchasing.lines.costWrong', 'Enter a unit cost for {name}. It can be 0.', { name })
    if (problem === 'taxRate') return t('purchasing.lines.taxWrong', 'Enter a tax rate from 0 to 100 for {name}.', { name })
  }
  return null
}
