"use client"

import * as React from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useOrganizationScopeVersion } from '@open-mercato/shared/lib/frontend/useOrganizationScope'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { CrudForm, type CrudField } from '@open-mercato/ui/backend/CrudForm'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { ErrorMessage, LoadingMessage } from '@open-mercato/ui/backend/detail'
import { apiCallOrThrow, readApiResultOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { buildOptimisticLockHeader } from '@open-mercato/ui/backend/utils/optimisticLock'
import { createCrudFormError } from '@open-mercato/ui/backend/utils/serverErrors'
import type { RulesView } from '../types'
import { APPROVALS_KEY } from './useApprovals'

const URL = '/api/approvals/rules'
type Values = { salesLimit: string; purchaseLimit: string; allowOwn: boolean }

const AMOUNT = /^\d{1,10}(\.\d{1,4})?$/
const typed = (value: unknown): string => String(value ?? '').trim().replace(/\s/g, '').replace(',', '.')

export default function RulesForm() {
  const t = useT()
  const queryClient = useQueryClient()
  const scopeVersion = useOrganizationScopeVersion()
  const { data, isLoading, error } = useQuery({ queryKey: [APPROVALS_KEY, 'rules', scopeVersion], queryFn: () => readApiResultOrThrow<RulesView>(URL) })

  const fields = React.useMemo<CrudField[]>(() => {
    const inCurrency = (label: string) => (data?.currency ? `${label} (${data.currency})` : label)
    const hint = t('approvals.rules.limitHint', 'The total with tax. Leave empty if these orders never need approval.')
    return [
      { id: 'salesLimit', type: 'text', label: inCurrency(t('approvals.rules.salesLimit', 'Sales orders above')), description: hint },
      { id: 'purchaseLimit', type: 'text', label: inCurrency(t('approvals.rules.purchaseLimit', 'Purchase orders above')), description: hint },
      { id: 'allowOwn', type: 'checkbox', label: t('approvals.rules.allowOwn', 'Approvers can approve their own orders'), description: t('approvals.rules.allowOwnHint', 'Turn this off if a second person always has to look.') },
    ]
  }, [data?.currency, t])

  if (isLoading) return <LoadingMessage label={t('approvals.rules.loading', 'Loading approval rules…')} />
  if (error || !data) return <ErrorMessage label={t('approvals.rules.loadError', 'We could not load the approval rules.')} />

  const save = async (values: Partial<Values>) => {
    const limits = { salesLimit: typed(values.salesLimit), purchaseLimit: typed(values.purchaseLimit) }
    const message = t('approvals.rules.invalid', 'Enter an amount, for example 1000. Leave it empty for no limit.')
    const wrong = Object.entries(limits).filter(([, value]) => value && !AMOUNT.test(value)).map(([id]) => [id, message])
    if (wrong.length) throw createCrudFormError(message, Object.fromEntries(wrong))
    await apiCallOrThrow(URL, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', ...buildOptimisticLockHeader(data.updatedAt ?? undefined) },
      body: JSON.stringify({ ...limits, allowOwn: Boolean(values.allowOwn) }),
    })
    await queryClient.invalidateQueries({ queryKey: [APPROVALS_KEY] })
    flash(t('approvals.rules.saved', 'Approval rules saved.'), 'success')
  }

  return (
    <CrudForm<Values>
      key={`${scopeVersion}-${data.updatedAt ?? 'new'}`}
      title={t('approvals.rules.title', 'Approval rules')}
      titleHeadingLevel={1}
      fields={fields}
      initialValues={{ salesLimit: data.salesLimit ?? '', purchaseLimit: data.purchaseLimit ?? '', allowOwn: data.allowOwn }}
      submitLabel={t('app.actions.save', 'Save')}
      onSubmit={save}
      disableOptimisticLock
    />
  )
}
