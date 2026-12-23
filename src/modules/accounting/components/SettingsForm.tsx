"use client"

import * as React from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { CrudForm, type CrudField, type CrudFormGroup } from '@open-mercato/ui/backend/CrudForm'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { apiCallOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import type { SettingsPage } from '../types'
import { AccountSelect } from './AccountSelect'
import { Started } from './Started'
import { useMonthNames } from './StartForm'
import { ACCOUNTING_KEY, useBooks } from './useBooks'
import { roleText } from './words'

const URL = '/api/accounting/settings'

export default function SettingsForm() {
  const page = useBooks<SettingsPage>('settings')
  return <Started from={page}>{(data) => <Form page={data} />}</Started>
}

function Form({ page: { settings, roles, banks, methods } }: { page: SettingsPage }) {
  const t = useT()
  const months = useMonthNames()
  const queryClient = useQueryClient()

  const fields = React.useMemo<CrudField[]>(() => [
    { id: 'startDay', type: 'date', label: t('accounting.fields.startDay', 'Start the books on'), required: true, description: t('accounting.settings.startHint', 'Another day adds or removes the entries in between. Locked months need to be unlocked first.') },
    { id: 'yearStartMonth', type: 'select', label: t('accounting.fields.yearStart', 'Your financial year starts in'), required: true, options: months },
    ...roles.map(({ role, choices }): CrudField => ({
      id: `role_${role}`,
      type: 'custom',
      label: roleText(t, role).label,
      description: roleText(t, role).hint,
      component: ({ value, setValue }) => <AccountSelect choices={choices} value={(value as string) || null} onChange={setValue} label={roleText(t, role).label} />,
    })),
    ...methods.map((method): CrudField => ({
      id: `method_${method.id}`,
      type: 'custom',
      label: method.name,
      component: ({ value, setValue }) => <AccountSelect choices={banks} value={(value as string) || settings.accounts.bank} onChange={setValue} label={method.name} />,
    })),
  ], [banks, methods, months, roles, settings.accounts.bank, t])

  const groups = React.useMemo<CrudFormGroup[]>(() => [
    { id: 'accounts', title: t('accounting.settings.accounts', 'Where automatic entries go'), description: t('accounting.settings.accountsHint', 'The usual choices are filled in. A change counts for new entries and for documents that change.'), column: 1, fields: roles.map(({ role }) => `role_${role}`) },
    { id: 'year', title: t('accounting.settings.year', 'Your financial year'), column: 2, fields: ['startDay', 'yearStartMonth'] },
    ...(methods.length ? [{ id: 'methods', title: t('accounting.settings.methods', 'Payment methods'), description: t('accounting.settings.methodsHint', 'Which account the money lands in, for example cash or your card reader.'), column: 2 as const, fields: methods.map((method) => `method_${method.id}`) }] : []),
  ], [methods, roles, t])

  const initialValues = React.useMemo(() => ({
    startDay: settings.startDay,
    yearStartMonth: String(settings.yearStartMonth),
    ...Object.fromEntries(roles.map(({ role }) => [`role_${role}`, settings.accounts[role]])),
    ...Object.fromEntries(methods.map((method) => [`method_${method.id}`, settings.methodAccounts[method.id] ?? ''])),
  }), [methods, roles, settings])

  const save = async (values: Record<string, unknown>) => {
    await apiCallOrThrow(URL, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        startDay: values.startDay,
        yearStartMonth: Number(values.yearStartMonth),
        accounts: Object.fromEntries(roles.map(({ role }) => [role, values[`role_${role}`]])),
        methodAccounts: Object.fromEntries(methods.flatMap((method) => (values[`method_${method.id}`] ? [[method.id, values[`method_${method.id}`]]] : []))),
      }),
    })
    await queryClient.invalidateQueries({ queryKey: [ACCOUNTING_KEY] })
    flash(t('accounting.settings.saved', 'Settings saved.'), 'success')
  }

  return (
    <CrudForm
      key={settings.updatedAt}
      title={t('accounting.settings.title', 'Accounting settings')}
      titleHeadingLevel={1}
      resourceKind="accounting.settings"
      fields={fields}
      groups={groups}
      initialValues={initialValues}
      optimisticLockUpdatedAt={settings.updatedAt}
      submitLabel={t('app.actions.save', 'Save')}
      onSubmit={save}
    />
  )
}
