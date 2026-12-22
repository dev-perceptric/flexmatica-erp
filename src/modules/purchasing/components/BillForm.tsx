"use client"

import * as React from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useQueryClient } from '@tanstack/react-query'
import { useT, type TranslateFn } from '@open-mercato/shared/lib/i18n/context'
import { CrudForm, type CrudField, type CrudFormGroup } from '@open-mercato/ui/backend/CrudForm'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { ErrorMessage, LoadingMessage, RecordNotFoundState } from '@open-mercato/ui/backend/detail'
import { apiCallOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { createCrudFormError } from '@open-mercato/ui/backend/utils/serverErrors'
import { fromDay, toDay } from '../../../lib/format'
import { minus } from '../../../lib/amounts'
import type { BillView, Order, OrderView, SupplierSummary } from '../types'
import { CurrencyField, linesProblem, rateOf, SupplierField } from './formFields'
import { LinesEditor } from './LinesEditor'
import { newLine, tidy, type DraftLine } from './lines'
import { PURCHASING_KEY, useCurrencies, usePurchasingRecord } from './usePurchasing'

const LIST = '/backend/supplier-bills'
const linesOf = (values: Record<string, unknown>): DraftLine[] => (values.lines as DraftLine[] | undefined) ?? []

/** What came in and was not billed yet. When nothing came in, everything that was ordered. */
function linesOfOrder(order: Order, t: TranslateFn): DraftLine[] {
  const goods = order.lines.some((line) => Number(line.received) > 0)
  const items = order.lines.flatMap((line) => {
    const left = minus(goods && line.variantId ? line.received : line.quantity, line.billed)
    return Number(left) > 0 ? [newLine({ orderLineId: line.id, name: line.name, sku: line.sku, quantity: tidy(left), unitCost: tidy(line.unitCost), taxRate: tidy(line.taxRate) })] : []
  })
  const shipping = Number(order.shipping) > 0 && !order.shippingBilled
    ? [newLine({ kind: 'shipping', name: t('purchasing.fields.shipping', 'Shipping'), unitCost: tidy(order.shipping) })]
    : []
  return [...items, ...shipping]
}

export default function BillForm({ id }: { id?: string }) {
  const t = useT()
  const router = useRouter()
  const orderId = useSearchParams()?.get('orderId')
  const queryClient = useQueryClient()
  const { data: bill, isLoading, error } = usePurchasingRecord<BillView>(id ? `bills/${encodeURIComponent(id)}` : null)
  const { data: orderView, isLoading: isOrderLoading } = usePurchasingRecord<OrderView>(!id && orderId ? `orders/${encodeURIComponent(orderId)}` : null)
  const { data: currencies, isLoading: areCurrenciesLoading } = useCurrencies()
  const order = orderView?.order
  const isFromOrder = Boolean(bill?.orderId ?? order)
  const isPaid = Number(bill?.paid ?? 0) > 0
  const home = id ? `${LIST}/${id}` : LIST

  const current = React.useMemo(() => {
    const source = bill ?? order
    return source ? { id: source.supplierId, name: source.supplierName } : null
  }, [bill, order])

  const fields = React.useMemo<CrudField[]>(() => {
    const dueFrom = (day: unknown, days: number): string => {
      const date = fromDay(typeof day === 'string' && day ? day : toDay(new Date())) as Date
      date.setDate(date.getDate() + days)
      return toDay(date)
    }
    return [
      {
        id: 'supplierId',
        type: 'custom',
        label: t('purchasing.fields.supplier', 'Supplier'),
        required: true,
        component: ({ value, values, setValue, setFormValue }) => (
          <SupplierField
            value={value}
            setValue={setValue}
            disabled={isFromOrder || isPaid}
            current={current}
            onPick={(supplier: SupplierSummary) => {
              setFormValue?.('dueOn', dueFrom(values?.billedOn, supplier.paymentTermsDays))
              const code = supplier.currencyCode ?? currencies?.base
              if (!code) return
              setFormValue?.('currencyCode', code)
              setFormValue?.('exchangeRate', rateOf(currencies, code))
            }}
          />
        ),
      },
      { id: 'supplierReference', type: 'text', label: t('purchasing.fields.supplierReference', 'Their number'), description: t('purchasing.bills.referenceHint', 'The number printed on the bill. It stops you from adding the same bill twice.'), maxLength: 120 },
      { id: 'billedOn', type: 'date', label: t('purchasing.fields.billedOn', 'Bill date'), required: true },
      { id: 'dueOn', type: 'date', label: t('purchasing.fields.dueOn', 'Due date'), description: t('purchasing.bills.dueHint', 'Leave empty to use the days to pay of this supplier.') },
      { id: 'currencyCode', type: 'custom', label: t('purchasing.fields.currency', 'Currency'), component: (props) => <CurrencyField {...props} disabled={isFromOrder || isPaid} currencies={currencies} /> },
      { id: 'note', type: 'textarea', label: t('purchasing.fields.note', 'Note'), maxLength: 4000, rows: 3 },
    ]
  }, [currencies, current, isFromOrder, isPaid, t])

  const groups = React.useMemo<CrudFormGroup[]>(() => [
    { id: 'supplier', title: t('purchasing.fields.supplier', 'Supplier'), column: 1, fields: ['supplierId', 'supplierReference'] },
    {
      id: 'lines',
      title: t('purchasing.bills.items', 'What they charge for'),
      column: 1,
      component: ({ values, setValue, errors }) => (
        <LinesEditor lines={linesOf(values)} onChange={(lines) => setValue('lines', lines)} currency={String(values.currencyCode || currencies?.base || 'USD')} error={errors.lines} />
      ),
    },
    { id: 'details', title: t('purchasing.orders.details', 'Details'), column: 2, fields: ['billedOn', 'dueOn', 'currencyCode', 'note'] },
  ], [currencies?.base, t])

  const initialValues = React.useMemo(() => {
    if (bill) {
      return {
        supplierId: bill.supplierId,
        supplierReference: bill.supplierReference ?? '',
        billedOn: bill.billedOn,
        dueOn: bill.dueOn,
        currencyCode: bill.currencyCode,
        exchangeRate: tidy(bill.exchangeRate),
        note: bill.note ?? '',
        lines: bill.lines.map((line) => newLine({ ...line, quantity: tidy(line.quantity), unitCost: tidy(line.unitCost), taxRate: tidy(line.taxRate) })),
      }
    }
    const code = order?.currencyCode ?? currencies?.base ?? ''
    return {
      supplierId: order?.supplierId ?? '',
      supplierReference: '',
      billedOn: toDay(new Date()),
      dueOn: undefined,
      currencyCode: code,
      exchangeRate: order ? tidy(order.exchangeRate) : rateOf(currencies, code),
      note: '',
      lines: order ? linesOfOrder(order, t) : [],
    }
  }, [bill, currencies, order, t])

  if ((id && isLoading) || isOrderLoading || areCurrenciesLoading) return <LoadingMessage label={t('purchasing.bills.loading', 'Loading bill…')} />
  if (error) return <ErrorMessage label={t('purchasing.bills.loadOneError', 'We could not load this bill.')} />
  if (id && !bill) return <RecordNotFoundState label={t('purchasing.bills.missing', 'We could not find this bill.')} backHref={LIST} backLabel={t('purchasing.bills.back', 'Back to supplier bills')} />

  const save = async (values: Record<string, unknown>) => {
    const lines = linesOf(values)
    const wrong: Record<string, string> = {}
    if (!values.supplierId) wrong.supplierId = t('purchasing.orders.supplierMissing', 'Choose a supplier.')
    if (!values.billedOn) wrong.billedOn = t('purchasing.bills.dateMissing', 'Enter the date on the bill.')
    const problem = linesProblem(t, lines)
    if (problem) wrong.lines = problem
    if (Object.keys(wrong).length) throw createCrudFormError(Object.values(wrong)[0], wrong)

    const { result } = await apiCallOrThrow<{ id: string }>(`/api/purchasing/bills${id ? `/${id}` : ''}`, {
      method: id ? 'PUT' : 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        ...(!id && order ? { orderId: order.id } : {}),
        supplierId: values.supplierId,
        supplierReference: values.supplierReference ?? '',
        ...(values.currencyCode ? { currencyCode: values.currencyCode } : {}),
        ...(values.exchangeRate ? { exchangeRate: values.exchangeRate } : {}),
        billedOn: values.billedOn,
        ...(values.dueOn ? { dueOn: values.dueOn } : {}),
        note: values.note ?? '',
        lines: lines.map((line) => ({ ...(line.id ? { id: line.id } : {}), orderLineId: line.orderLineId ?? null, kind: line.kind ?? 'item', name: line.name, quantity: line.quantity, unitCost: line.unitCost, taxRate: line.taxRate })),
      }),
    })
    await queryClient.invalidateQueries({ queryKey: [PURCHASING_KEY] })
    flash(t('purchasing.bills.saved', 'Bill saved.'), 'success')
    router.push(`${LIST}/${result?.id ?? id}`)
  }

  return (
    <CrudForm
      key={bill?.updatedAt ?? order?.id ?? 'new'}
      title={bill ? t('purchasing.orders.edit', 'Edit {number}', { number: bill.number }) : order ? t('purchasing.bills.newFor', 'New bill for {number}', { number: order.number }) : t('purchasing.bills.add', 'Add supplier bill')}
      titleHeadingLevel={1}
      backHref={home}
      cancelHref={home}
      resourceKind="purchasing.bill"
      resourceId={id}
      fields={fields}
      groups={groups}
      initialValues={initialValues}
      optimisticLockUpdatedAt={bill?.updatedAt}
      submitLabel={t('app.actions.save', 'Save')}
      onSubmit={save}
    />
  )
}
