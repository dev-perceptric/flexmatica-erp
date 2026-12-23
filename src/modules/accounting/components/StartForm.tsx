"use client"

import * as React from 'react'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import { CrudForm, type CrudField } from '@open-mercato/ui/backend/CrudForm'
import { createCrudFormError } from '@open-mercato/ui/backend/utils/serverErrors'
import { Picture } from '../../../components/pictures/Picture'
import { toDay } from '../../../lib/format'
import { useBooksActions } from './useBooks'

export function useMonthNames(): Array<{ value: string; label: string }> {
  const locale = useLocale()
  return React.useMemo(() => {
    const names = new Intl.DateTimeFormat(locale, { month: 'long' })
    return Array.from({ length: 12 }, (_, month) => ({ value: String(month + 1), label: names.format(new Date(2026, month, 1)) }))
  }, [locale])
}

/** The few answers accounting needs before it can start. */
export function StartForm() {
  const t = useT()
  const months = useMonthNames()
  const { send } = useBooksActions()

  const fields = React.useMemo<CrudField[]>(() => [
    {
      id: 'startDay',
      type: 'date',
      label: t('accounting.fields.startDay', 'Start the books on'),
      required: true,
      description: t('accounting.start.dayHint', 'Everything from this day on goes into the books, also what you already added. The first day of your financial year works well, or the first day of the month you switch over.'),
    },
    {
      id: 'yearStartMonth',
      type: 'select',
      label: t('accounting.fields.yearStart', 'Your financial year starts in'),
      required: true,
      options: months,
      description: t('accounting.start.yearHint', 'January for most companies. You can change it later.'),
    },
    {
      id: 'claimsTax',
      type: 'select',
      label: t('accounting.fields.claimsTax', 'Can you claim back the tax on what you buy?'),
      required: true,
      options: [
        { value: 'yes', label: t('accounting.start.claims', 'Yes, like VAT or GST') },
        { value: 'no', label: t('accounting.start.claimsNot', 'No, like US sales tax') },
      ],
      description: t('accounting.start.taxHint', 'If you can’t, that tax is part of your costs. Your accountant will know, and you can change it later.'),
    },
  ], [months, t])

  const start = async (values: Record<string, unknown>) => {
    if (!values.startDay) {
      const message = t('accounting.start.dayMissing', 'Choose the day your books start.')
      throw createCrudFormError(message, { startDay: message })
    }
    await send({
      method: 'POST',
      url: '/api/accounting/start',
      body: { startDay: values.startDay, yearStartMonth: Number(values.yearStartMonth), claimsTax: values.claimsTax === 'yes' },
      resourceKind: 'accounting.settings',
    }, t('accounting.start.done', 'Accounting is on.'))
  }

  return (
    <div className="grid gap-8 lg:grid-cols-5">
      <div className="space-y-4 lg:col-span-2">
        <Picture name="papers" className="w-56" />
        <h2 className="text-lg font-semibold">{t('accounting.start.title', 'Let your books keep themselves')}</h2>
        <p className="text-sm text-muted-foreground">{t('accounting.start.what', 'Every invoice, payment, supplier bill and delivery gets its journal entry by itself. You see your profit and what you owe at any moment, and your accountant gets complete books.')}</p>
        <p className="text-sm text-muted-foreground">{t('accounting.start.advice', 'It helps to show your accountant the first month before you rely on the numbers. Tax rules differ by country, so please keep your current system until then.')}</p>
      </div>
      <div className="lg:col-span-3">
        <CrudForm
          embedded
          fields={fields}
          initialValues={{ startDay: toDay(new Date(new Date().getFullYear(), 0, 1)), yearStartMonth: '1', claimsTax: 'yes' }}
          submitLabel={t('accounting.start.action', 'Turn on accounting')}
          onSubmit={start}
          disableOptimisticLock
        />
      </div>
    </div>
  )
}
