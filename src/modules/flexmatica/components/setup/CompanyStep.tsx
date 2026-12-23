"use client"

import * as React from 'react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import type { CrudField } from '@open-mercato/ui/backend/CrudForm'
import { createCrudFormError } from '@open-mercato/ui/backend/utils/serverErrors'
import type { SetupGuide } from '../../types'
import { create, numberFrom, send, textFrom } from './save'
import { StepForm, type Moves } from './StepForm'

/** For a company that has no currencies yet. The full list is under Settings. */
const COMMON = ['USD', 'EUR', 'GBP', 'AUD', 'CAD', 'CHF', 'JPY', 'KRW', 'PLN', 'SGD', 'VND']

const nameOf = (code: string) => new Intl.DisplayNames('en', { type: 'currency' }).of(code) ?? code
const decimalsOf = (code: string) => new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits

export function CompanyStep({ guide, reload, moves }: { guide: SetupGuide; reload: () => Promise<void>; moves: Moves }) {
  const t = useT()
  const { company, currencies, scope } = guide

  const fields = React.useMemo<CrudField[]>(() => {
    const known = new Map([...COMMON.map((code) => [code, nameOf(code)] as const), ...currencies.items.map(({ code, name }) => [code, name] as const)])
    return [
      { id: 'businessName', type: 'text', label: t('flexmatica.guide.company.businessName', 'Business name'), required: true, layout: 'half' },
      { id: 'taxId', type: 'text', label: t('flexmatica.guide.company.taxId', 'Tax ID'), placeholder: t('flexmatica.guide.optional', 'Optional'), layout: 'half' },
      { id: 'address', type: 'textarea', label: t('flexmatica.guide.company.address', 'Business address'), rows: 3, required: true },
      {
        id: 'currency',
        type: 'select',
        label: t('flexmatica.guide.company.currency', 'Main currency'),
        description: currencies.isFixed
          ? t('flexmatica.guide.company.currencyFixed', 'Your orders already use this, so it can’t be changed here.')
          : t('flexmatica.guide.company.currencyHint', 'Your reports add everything up in this currency.'),
        options: [...known].sort(([a], [b]) => a.localeCompare(b)).map(([value, name]) => ({ value, label: `${value} · ${name}` })),
        required: true,
        disabled: currencies.isFixed,
        layout: 'half',
      },
      { id: 'paymentTermsDays', type: 'number', label: t('flexmatica.guide.company.days', 'Days to pay an invoice'), description: t('flexmatica.guide.company.daysHint', 'Use 0 if invoices are due the same day.'), layout: 'half' },
      { id: 'paymentInstructions', type: 'textarea', label: t('flexmatica.guide.company.howToPay', 'How customers pay you'), placeholder: t('flexmatica.guide.company.howToPayExample', 'For example, your bank details'), rows: 3 },
    ]
  }, [currencies, t])

  const save = async (values: Record<string, unknown>) => {
    const days = numberFrom(values.paymentTermsDays) ?? 0
    if (!Number.isInteger(days) || days < 0 || days > 365) {
      const message = t('flexmatica.guide.company.daysWrong', 'Enter a whole number from 0 to 365.')
      throw createCrudFormError(message, { paymentTermsDays: message })
    }
    const code = textFrom(values.currency)
    if (code && code !== currencies.base) {
      const existing = currencies.items.find((item) => item.code === code)
      if (existing) await send('PUT', '/api/currencies/currencies', { ...scope, id: existing.id, isBase: true })
      else await create('/api/currencies/currencies', { ...scope, code, name: nameOf(code), decimalPlaces: decimalsOf(code), isBase: true, isActive: true })
    }
    await send('PUT', '/api/invoicing/settings', {
      businessName: textFrom(values.businessName),
      address: textFrom(values.address),
      taxId: textFrom(values.taxId),
      paymentTermsDays: days,
      paymentInstructions: textFrom(values.paymentInstructions),
    })
  }

  return (
    <StepForm
      fields={fields}
      initialValues={{ ...company, businessName: company.businessName || company.companyName, currency: currencies.base ?? '' }}
      save={save}
      onSaved={async () => { await reload(); moves.next() }}
      moves={moves}
    />
  )
}
