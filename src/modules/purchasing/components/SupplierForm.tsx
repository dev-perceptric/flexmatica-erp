"use client"

import * as React from 'react'
import { useRouter } from 'next/navigation'
import { useQueryClient } from '@tanstack/react-query'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { CrudForm, type CrudField, type CrudFormGroup } from '@open-mercato/ui/backend/CrudForm'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { ErrorMessage, LoadingMessage, RecordNotFoundState } from '@open-mercato/ui/backend/detail'
import { apiCallOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { collectCustomFieldValues } from '@open-mercato/ui/backend/utils/customFieldValues'
import { createCrudFormError } from '@open-mercato/ui/backend/utils/serverErrors'
import { withFieldKeys } from '../../../components/records/customFields'
import type { Supplier } from '../types'
import { PURCHASING_KEY, useCurrencies, useMay, usePurchasingRecord } from './usePurchasing'

const LIST = '/backend/suppliers'
const TEXTS = ['name', 'contactName', 'email', 'phone', 'address', 'taxId', 'paymentDetails', 'notes', 'currencyCode'] as const

export default function SupplierForm({ id }: { id?: string }) {
  const t = useT()
  const router = useRouter()
  const queryClient = useQueryClient()
  const may = useMay()
  const { data: supplier, isLoading, error } = usePurchasingRecord<Supplier>(id ? `suppliers/${encodeURIComponent(id)}` : null)
  const { data: currencies } = useCurrencies()
  const back = t('purchasing.suppliers.back', 'Back to suppliers')

  const fields = React.useMemo<CrudField[]>(() => [
    { id: 'name', type: 'text', label: t('purchasing.fields.name', 'Name'), required: true, maxLength: 200 },
    { id: 'contactName', type: 'text', label: t('purchasing.fields.contactName', 'Contact person'), layout: 'half', maxLength: 200 },
    { id: 'phone', type: 'text', label: t('purchasing.fields.phone', 'Phone'), layout: 'half', maxLength: 60 },
    { id: 'email', type: 'text', label: t('purchasing.fields.email', 'Email'), maxLength: 320 },
    { id: 'address', type: 'textarea', label: t('purchasing.fields.address', 'Address'), maxLength: 1000, rows: 3 },
    { id: 'taxId', type: 'text', label: t('purchasing.fields.taxId', 'Tax ID'), maxLength: 60 },
    {
      id: 'currencyCode',
      type: 'select',
      label: t('purchasing.fields.supplierCurrency', 'Supplier currency'),
      description: t('purchasing.suppliers.currencyHint', 'Default currency for new purchase orders. Leave empty to use your base currency.'),
      options: (currencies?.items ?? []).map(({ code, name }) => ({ value: code, label: `${code} · ${name}` })),
    },
    { id: 'paymentTermsDays', type: 'number', label: t('purchasing.fields.paymentTermsDays', 'Payment terms (days)'), description: t('purchasing.suppliers.termsHint', 'Determines the due date of new bills.') },
    { id: 'paymentDetails', type: 'textarea', label: t('purchasing.fields.paymentDetails', 'Payment details'), description: t('purchasing.suppliers.paymentHint', 'For example, bank details. Shown when you record a payment.'), maxLength: 1000, rows: 3 },
    { id: 'notes', type: 'textarea', label: t('purchasing.fields.notes', 'Notes'), maxLength: 4000, rows: 3 },
    { id: 'isActive', type: 'checkbox', label: t('purchasing.fields.isActive', 'Active'), description: t('purchasing.suppliers.activeHint', 'Deactivate to block new orders. Existing orders and bills are kept.') },
  ], [currencies?.items, t])

  const groups = React.useMemo<CrudFormGroup[]>(() => [
    { id: 'contact', title: t('purchasing.suppliers.contact', 'Supplier'), column: 1, fields: ['name', 'contactName', 'phone', 'email', 'address', 'taxId'] },
    { id: 'paying', title: t('purchasing.suppliers.paying', 'Payment terms'), column: 2, fields: ['currencyCode', 'paymentTermsDays', 'paymentDetails'] },
    { id: 'more', title: t('purchasing.suppliers.more', 'Additional details'), column: 2, fields: ['notes', 'isActive'] },
    { id: 'custom', title: t('app.customFields', 'Custom fields'), column: 1, kind: 'customFields' },
  ], [t])

  const initialValues = React.useMemo(
    () => (supplier ? { ...supplier, currencyCode: supplier.currencyCode ?? '', ...withFieldKeys(supplier.custom) } : { paymentTermsDays: 30, isActive: true }),
    [supplier],
  )

  if (id && isLoading) return <LoadingMessage label={t('purchasing.suppliers.loading', 'Loading supplier…')} />
  if (error) return <ErrorMessage label={t('purchasing.suppliers.loadOneError', 'We could not load this supplier.')} />
  if (id && !supplier) return <RecordNotFoundState label={t('purchasing.suppliers.missing', 'We could not find this supplier.')} backHref={LIST} backLabel={back} />

  const done = async (message: string) => {
    await queryClient.invalidateQueries({ queryKey: [PURCHASING_KEY] })
    flash(message, 'success')
    router.push(LIST)
  }
  const save = async (values: Record<string, unknown>) => {
    const days = Number(values.paymentTermsDays ?? 0)
    if (!Number.isInteger(days) || days < 0 || days > 365) {
      const message = t('purchasing.suppliers.daysInvalid', 'Enter a whole number from 0 to 365.')
      throw createCrudFormError(message, { paymentTermsDays: message })
    }
    const body = {
      ...Object.fromEntries(TEXTS.map((key) => [key, typeof values[key] === 'string' ? values[key] : ''])),
      paymentTermsDays: days,
      isActive: values.isActive !== false,
      customFields: collectCustomFieldValues(values),
    }
    await apiCallOrThrow(`/api/purchasing/suppliers${id ? `/${id}` : ''}`, { method: id ? 'PUT' : 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    await done(t('purchasing.suppliers.saved', 'Supplier saved.'))
  }
  const remove = async () => {
    await apiCallOrThrow(`/api/purchasing/suppliers/${id}`, { method: 'DELETE' })
    await done(t('purchasing.suppliers.deleted', 'Supplier deleted.'))
  }
  const canManage = may('suppliers.manage')

  return (
    <CrudForm
      key={supplier?.updatedAt ?? 'new'}
      title={supplier?.name ?? t('purchasing.suppliers.add', 'Add supplier')}
      titleHeadingLevel={1}
      backHref={LIST}
      cancelHref={LIST}
      entityId="purchasing:purchasing_supplier"
      resourceKind="purchasing.supplier"
      resourceId={id}
      versionHistory={id ? { resourceKind: 'purchasing.supplier', resourceId: id } : undefined}
      fields={fields}
      groups={groups}
      initialValues={initialValues}
      optimisticLockUpdatedAt={supplier?.updatedAt}
      readOnly={Boolean(id) && !canManage}
      submitLabel={t('app.actions.save', 'Save')}
      onSubmit={save}
      onDelete={id && canManage ? remove : undefined}
      deleteVisible={Boolean(id) && canManage}
    />
  )
}
