"use client"

import * as React from 'react'
import { useQuery } from '@tanstack/react-query'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import type { CrudField } from '@open-mercato/ui/backend/CrudForm'
import { readApiResultOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { createCrudFormError } from '@open-mercato/ui/backend/utils/serverErrors'
import { formatQuantity } from '../../../../lib/format'
import type { SetupGuide } from '../../types'
import { Added } from './Added'
import { codeFrom, create, createOrChange, numberFrom, randomCode, send, textFrom } from './save'
import { StepForm, type Moves } from './StepForm'

type TaxRate = { id: string; name: string; rate: string | number }
type PriceKind = { id: string; code: string; isPromotion?: boolean; is_promotion?: boolean }
const NO_TAX = 'none'

/** The kind that holds the everyday price. Companies normally have one. */
async function everydayPrice(scope: SetupGuide['scope']): Promise<string> {
  const { items } = await readApiResultOrThrow<{ items: PriceKind[] }>('/api/catalog/price-kinds?page=1&pageSize=100')
  const kind = items.find((item) => item.code === 'regular') ?? items.find((item) => !(item.isPromotion ?? item.is_promotion))
  return kind?.id ?? create('/api/catalog/price-kinds', { ...scope, code: 'regular', title: 'Regular', displayMode: 'excluding-tax', isPromotion: false, isActive: true })
}

export function ProductStep({ guide, reload, moves }: { guide: SetupGuide; reload: () => Promise<void>; moves: Moves }) {
  const t = useT()
  const locale = useLocale()
  const { products, place: { warehouse, shelf }, scope, userId, currencies: { base } } = guide
  const [isAdding, setAdding] = React.useState(!products.length)
  const [round, setRound] = React.useState(0)
  // What is saved already, in case a later part fails. Trying again goes on from there.
  const made = React.useRef<{ product?: string; variant?: string; hasPrice?: boolean; hasStock?: boolean; sku?: string }>({})
  const { data: taxRates } = useQuery({
    queryKey: ['flexmatica', 'tax-rates', scope.organizationId],
    queryFn: () => readApiResultOrThrow<{ items: TaxRate[] }>('/api/sales/tax-rates?page=1&pageSize=100').then(({ items }) => items),
  })
  const hasPlace = Boolean(warehouse && shelf)

  const fields = React.useMemo<CrudField[]>(() => [
    { id: 'name', type: 'text', label: t('flexmatica.guide.product.fields.name', 'Name'), placeholder: t('flexmatica.guide.product.fields.nameExample', 'For example, Oak desk'), required: true, layout: 'half' },
    { id: 'sku', type: 'text', label: t('flexmatica.guide.product.fields.sku', 'Product code (SKU)'), placeholder: t('flexmatica.guide.product.fields.skuExample', 'Made from the name if you leave it empty'), layout: 'half' },
    { id: 'price', type: 'decimal', label: t('flexmatica.guide.product.fields.price', 'Price for one, before tax ({currency})', { currency: base ?? '' }), required: true, layout: 'half' },
    {
      id: 'tax',
      type: 'select',
      label: t('flexmatica.guide.product.fields.tax', 'Tax'),
      options: [{ value: NO_TAX, label: t('flexmatica.guide.product.fields.noTax', 'No tax') }, ...(taxRates ?? []).map(({ id, name }) => ({ value: id, label: name }))],
      layout: 'half',
    },
    ...(warehouse && shelf ? [{
      id: 'quantity',
      type: 'decimal' as const,
      label: t('flexmatica.guide.product.fields.quantity', 'How many do you have now?'),
      description: t('flexmatica.guide.product.fields.quantityHint', 'We put them on shelf {shelf} in {warehouse}.', { shelf: shelf.code, warehouse: warehouse.name }),
      layout: 'half' as const,
    }] : []),
  ], [base, shelf, t, taxRates, warehouse])

  if (!isAdding) {
    return (
      <Added
        href="/backend/catalog/products"
        moves={moves}
        addLabel={t('flexmatica.guide.product.add', 'Add another product')}
        onAdd={() => setAdding(true)}
        items={products.map(({ productId, variantId, name, onHand }) => ({ id: variantId ?? productId, name, detail: onHand ? t('flexmatica.guide.product.inStock', '{quantity} in stock', { quantity: formatQuantity(onHand, locale) }) : null }))}
      />
    )
  }

  const save = async (values: Record<string, unknown>) => {
    const name = textFrom(values.name)
    const price = numberFrom(values.price)
    const quantity = numberFrom(values.quantity) ?? 0
    const wrong: Record<string, string> = {}
    if (price === null || price < 0) wrong.price = t('flexmatica.guide.product.priceWrong', 'Enter the price as a number, for example 24.50.')
    if (quantity < 0) wrong.quantity = t('flexmatica.guide.product.quantityWrong', 'Enter how many you have, for example 12.')
    if (!base) wrong.price = t('flexmatica.guide.product.noCurrency', 'Choose your main currency in the first step, so this price has one.')
    const problem = Object.values(wrong)[0]
    if (problem) throw createCrudFormError(problem, wrong)

    const steps = made.current
    const typedSku = textFrom(values.sku)
    if (!typedSku) steps.sku ??= [codeFrom(name), randomCode()].filter(Boolean).join('-')
    const sku = typedSku || steps.sku
    const tax = textFrom(values.tax)
    const taxRateId = tax && tax !== NO_TAX ? tax : null
    steps.product = await createOrChange('/api/catalog/products', steps.product, { ...scope, title: name, sku, taxRateId, productType: 'simple', primaryCurrencyCode: base, isActive: true })
    steps.variant = await createOrChange('/api/catalog/variants', steps.variant, { ...scope, productId: steps.product, name, sku, taxRateId, isDefault: true, isActive: true })
    if (!steps.hasPrice) {
      await send('POST', '/api/catalog/prices', { ...scope, productId: steps.product, variantId: steps.variant, priceKindId: await everydayPrice(scope), currencyCode: base, unitPriceNet: price, taxRateId, minQuantity: 1 })
      steps.hasPrice = true
    }
    if (warehouse && shelf && quantity > 0 && !steps.hasStock) {
      await send('POST', '/api/wms/inventory/receive', { ...scope, warehouseId: warehouse.id, locationId: shelf.id, catalogVariantId: steps.variant, quantity, referenceType: 'manual', referenceId: crypto.randomUUID(), performedBy: userId })
      steps.hasStock = true
    }
  }

  return (
    <>
      {hasPlace ? null : <p className="mb-6 rounded-lg bg-muted px-4 py-3 text-sm text-muted-foreground">{t('flexmatica.guide.product.noPlace', 'You didn’t add a place for stock yet, so we only save the product and its price.')}</p>}
      <StepForm
        key={round}
        fields={fields}
        initialValues={{ tax: NO_TAX }}
        save={save}
        onSaved={async (again) => {
          made.current = {}
          await reload()
          if (again) setRound(round + 1)
          else moves.next()
        }}
        moves={moves}
        againLabel={t('flexmatica.guide.saveAndAdd', 'Save and add another')}
      />
    </>
  )
}
