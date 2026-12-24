"use client"

import * as React from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useOrganizationScopeVersion } from '@open-mercato/shared/lib/frontend/useOrganizationScope'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { CrudForm, type CrudField } from '@open-mercato/ui/backend/CrudForm'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { ErrorMessage, LoadingMessage } from '@open-mercato/ui/backend/detail'
import { apiCallOrThrow, readApiResultOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { createCrudFormError } from '@open-mercato/ui/backend/utils/serverErrors'
import type { InvoiceSettings, InvoiceSettingsPage } from '../types'
import { INVOICES_KEY } from './useInvoiceActions'

const URL = '/api/invoicing/settings'

export default function InvoiceSettingsForm() {
  const t = useT()
  const queryClient = useQueryClient()
  const scopeVersion = useOrganizationScopeVersion()
  const { data, isLoading, error } = useQuery({
    queryKey: [INVOICES_KEY, 'settings', scopeVersion],
    queryFn: () => readApiResultOrThrow<InvoiceSettingsPage>(URL),
  })

  const fields = React.useMemo<CrudField[]>(() => [
    { id: 'businessName', type: 'text', label: t('invoicing.settings.businessName', 'Legal business name'), description: t('invoicing.settings.businessNameHint', 'Leave empty to use the name of your company in Flexmatica.') },
    { id: 'address', type: 'textarea', label: t('invoicing.settings.address', 'Business address') },
    { id: 'taxId', type: 'text', label: t('invoicing.settings.taxId', 'Tax ID') },
    { id: 'paymentTermsDays', type: 'number', label: t('invoicing.settings.paymentTermsDays', 'Payment terms (days)'), description: t('invoicing.settings.paymentTermsHint', 'Determines the due date of new invoices. Enter 0 for due on receipt.') },
    { id: 'paymentInstructions', type: 'textarea', label: t('invoicing.settings.paymentInstructions', 'Payment instructions'), description: t('invoicing.settings.paymentInstructionsHint', 'For example, your bank details. Printed on every invoice.') },
  ], [t])

  if (isLoading) return <LoadingMessage label={t('invoicing.settings.loading', 'Loading settings…')} />
  if (error || !data) return <ErrorMessage label={t('invoicing.settings.loadError', 'We could not load these details.')} />

  const save = async (values: Partial<InvoiceSettings>) => {
    const days = Number(values.paymentTermsDays ?? 0)
    if (!Number.isInteger(days) || days < 0 || days > 365) {
      const message = t('invoicing.settings.daysInvalid', 'Enter a whole number from 0 to 365.')
      throw createCrudFormError(message, { paymentTermsDays: message })
    }
    await apiCallOrThrow(URL, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        businessName: values.businessName ?? '',
        address: values.address ?? '',
        taxId: values.taxId ?? '',
        paymentTermsDays: days,
        paymentInstructions: values.paymentInstructions ?? '',
      }),
    })
    await queryClient.invalidateQueries({ queryKey: [INVOICES_KEY] })
    flash(t('invoicing.settings.saved', 'Details saved.'), 'success')
  }

  return (
    <CrudForm<InvoiceSettings>
      key={scopeVersion}
      title={t('invoicing.settings.title', 'Company and invoice settings for {company}', { company: data.companyName })}
      titleHeadingLevel={1}
      entityId="invoicing:settings"
      fields={fields}
      initialValues={data}
      submitLabel={t('invoicing.actions.save', 'Save')}
      onSubmit={save}
      disableOptimisticLock
    />
  )
}
