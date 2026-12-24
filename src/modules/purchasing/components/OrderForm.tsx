"use client"

import * as React from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useQueryClient } from '@tanstack/react-query'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { CrudForm, type CrudField, type CrudFormGroup } from '@open-mercato/ui/backend/CrudForm'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { ErrorMessage, LoadingMessage, RecordNotFoundState } from '@open-mercato/ui/backend/detail'
import { apiCallOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { collectCustomFieldValues } from '@open-mercato/ui/backend/utils/customFieldValues'
import { createCrudFormError } from '@open-mercato/ui/backend/utils/serverErrors'
import { withFieldKeys } from '../../../components/records/customFields'
import type { OrderView, Supplier } from '../types'
import { CurrencyField, linesProblem, rateOf, SupplierField } from './formFields'
import { LinesEditor } from './LinesEditor'
import { isNumber, newLine, tidy, type DraftLine } from './lines'
import { PURCHASING_KEY, useCurrencies, usePurchasingRecord } from './usePurchasing'

const LIST = '/backend/purchase-orders'
const linesOf = (values: Record<string, unknown>): DraftLine[] => (values.lines as DraftLine[] | undefined) ?? []

export default function OrderForm({ id }: { id?: string }) {
  const t = useT()
  const router = useRouter()
  const supplierId = useSearchParams()?.get('supplierId')
  const queryClient = useQueryClient()
  const { data, isLoading, error } = usePurchasingRecord<OrderView>(id ? `orders/${encodeURIComponent(id)}` : null)
  const { data: preset, isLoading: isPresetLoading } = usePurchasingRecord<Supplier>(!id && supplierId ? `suppliers/${encodeURIComponent(supplierId)}` : null)
  const { data: currencies, isLoading: areCurrenciesLoading } = useCurrencies()
  const order = data?.order
  const home = id ? `${LIST}/${id}` : LIST

  // Goods that came in or were billed fix who they came from and in which currency.
  const isFixed = Boolean(order && (order.shippingBilled || order.lines.some((line) => Number(line.received) > 0 || Number(line.billed) > 0)))
  const current = React.useMemo(
    () => (order ? { id: order.supplierId, name: order.supplierName } : preset ? { id: preset.id, name: preset.name } : null),
    [order, preset],
  )

  const fields = React.useMemo<CrudField[]>(() => [
    {
      id: 'supplierId',
      type: 'custom',
      label: t('purchasing.fields.supplier', 'Supplier'),
      required: true,
      component: ({ value, setValue, setFormValue }) => (
        <SupplierField
          value={value}
          setValue={setValue}
          disabled={isFixed}
          current={current}
          onPick={(supplier) => {
            const code = supplier.currencyCode ?? currencies?.base
            if (!code) return
            setFormValue?.('currencyCode', code)
            setFormValue?.('exchangeRate', rateOf(currencies, code))
          }}
        />
      ),
    },
    { id: 'expectedOn', type: 'date', label: t('purchasing.fields.expectedOn', 'Expected delivery date'), description: t('purchasing.orders.expectedHint', 'The delivery date confirmed by your supplier.') },
    {
      id: 'currencyCode',
      type: 'custom',
      label: t('purchasing.fields.currency', 'Currency'),
      component: (props) => <CurrencyField {...props} disabled={isFixed} currencies={currencies} />,
    },
    { id: 'shipping', type: 'decimal', label: t('purchasing.fields.shipping', 'Freight'), description: t('purchasing.orders.shippingHint', 'Allocated to the unit cost of the products by value.'), disabled: isFixed },
    { id: 'note', type: 'textarea', label: t('purchasing.fields.orderNote', 'Note to the supplier'), description: t('purchasing.orders.noteHint', 'Printed on the purchase order.'), maxLength: 4000, rows: 3 },
  ], [currencies, current, isFixed, t])

  const groups = React.useMemo<CrudFormGroup[]>(() => [
    { id: 'supplier', title: t('purchasing.fields.supplier', 'Supplier'), column: 1, fields: ['supplierId'] },
    {
      id: 'lines',
      title: t('purchasing.orders.items', 'Order lines'),
      column: 1,
      component: ({ values, setValue, errors }) => (
        <LinesEditor
          lines={linesOf(values)}
          onChange={(lines) => setValue('lines', lines)}
          currency={String(values.currencyCode || currencies?.base || 'USD')}
          shipping={String(values.shipping ?? '')}
          error={errors.lines}
          products={{ supplierId: typeof values.supplierId === 'string' && values.supplierId ? values.supplierId : null }}
        />
      ),
    },
    { id: 'details', title: t('purchasing.orders.details', 'Details'), column: 2, fields: ['expectedOn', 'currencyCode', 'shipping', 'note'] },
    { id: 'custom', title: t('app.customFields', 'Custom fields'), column: 2, kind: 'customFields' },
  ], [currencies?.base, t])

  const initialValues = React.useMemo(() => {
    if (order) {
      return {
        supplierId: order.supplierId,
        currencyCode: order.currencyCode,
        exchangeRate: tidy(order.exchangeRate),
        expectedOn: order.expectedOn ?? undefined,
        shipping: tidy(order.shipping),
        note: order.note ?? '',
        lines: order.lines.map((line) => newLine({ ...line, quantity: tidy(line.quantity), unitCost: tidy(line.unitCost), taxRate: tidy(line.taxRate) })),
        ...withFieldKeys(order.custom),
      }
    }
    const code = preset?.currencyCode ?? currencies?.base ?? ''
    return { supplierId: preset?.id ?? '', currencyCode: code, exchangeRate: rateOf(currencies, code), shipping: '0', note: '', lines: [] }
  }, [currencies, order, preset])

  if ((id && isLoading) || isPresetLoading || areCurrenciesLoading) return <LoadingMessage label={t('purchasing.orders.loading', 'Loading purchase order…')} />
  if (error) return <ErrorMessage label={t('purchasing.orders.loadOneError', 'We could not load this purchase order.')} />
  if (id && !order) return <RecordNotFoundState label={t('purchasing.orders.missing', 'We could not find this purchase order.')} backHref={LIST} backLabel={t('purchasing.orders.back', 'Back to purchase orders')} />

  const save = async (values: Record<string, unknown>) => {
    const lines = linesOf(values)
    const wrong: Record<string, string> = {}
    if (!values.supplierId) wrong.supplierId = t('purchasing.orders.supplierMissing', 'Choose a supplier.')
    const problem = linesProblem(t, lines)
    if (problem) wrong.lines = problem
    const shipping = String(values.shipping || '0')
    if (!isNumber(shipping, 4)) wrong.shipping = t('purchasing.errors.amount', 'Enter an amount, for example 12.50.')
    if (Object.keys(wrong).length) throw createCrudFormError(Object.values(wrong)[0], wrong)

    const { result } = await apiCallOrThrow<{ id: string }>(`/api/purchasing/orders${id ? `/${id}` : ''}`, {
      method: id ? 'PUT' : 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        supplierId: values.supplierId,
        ...(values.currencyCode ? { currencyCode: values.currencyCode } : {}),
        ...(values.exchangeRate ? { exchangeRate: values.exchangeRate } : {}),
        expectedOn: values.expectedOn || null,
        shipping,
        note: values.note ?? '',
        lines: lines.map((line) => ({ ...(line.id ? { id: line.id } : {}), variantId: line.variantId ?? null, name: line.name, quantity: line.quantity, unitCost: line.unitCost, taxRate: line.taxRate })),
        customFields: collectCustomFieldValues(values),
      }),
    })
    await queryClient.invalidateQueries({ queryKey: [PURCHASING_KEY] })
    flash(t('purchasing.orders.saved', 'Purchase order saved.'), 'success')
    router.push(`${LIST}/${result?.id ?? id}`)
  }

  return (
    <CrudForm
      key={order?.updatedAt ?? 'new'}
      title={order ? t('purchasing.orders.edit', 'Edit {number}', { number: order.number }) : t('purchasing.orders.new', 'New purchase order')}
      titleHeadingLevel={1}
      backHref={home}
      cancelHref={home}
      entityId="purchasing:purchasing_order"
      resourceKind="purchasing.order"
      resourceId={id}
      fields={fields}
      groups={groups}
      initialValues={initialValues}
      optimisticLockUpdatedAt={order?.updatedAt}
      submitLabel={order && order.status !== 'draft' ? t('app.actions.save', 'Save') : t('purchasing.orders.saveDraft', 'Save draft')}
      onSubmit={save}
    />
  )
}
