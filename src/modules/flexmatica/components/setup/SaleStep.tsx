"use client"

import * as React from 'react'
import Link from 'next/link'
import { CheckCircle2, Circle, CircleDot } from 'lucide-react'
import { useLocale, useT, type TranslateFn } from '@open-mercato/shared/lib/i18n/context'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { useGuardedMutation } from '@open-mercato/ui/backend/injection/useGuardedMutation'
import { Button } from '@open-mercato/ui/primitives/button'
import { Input } from '@open-mercato/ui/primitives/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@open-mercato/ui/primitives/select'
import type { PictureName } from '../../../../components/pictures/names'
import { formatMoney, formatQuantity, payableAmount, toDay } from '../../../../lib/format'
import type { SetupGuide, SetupSale } from '../../types'
import { create, numberFrom, send, statusId } from './save'
import { StepButtons, type Moves } from './StepForm'

const STAGES = ['order', 'ship', 'invoice', 'pay'] as const
type Stage = (typeof STAGES)[number]

/** The part of the sale that comes next, or null when the sale is finished. */
export function stageOf(sale: SetupSale | null, isShippingSkipped: boolean): Stage | null {
  if (!sale) return 'order'
  if (!sale.isShipped && !isShippingSkipped) return 'ship'
  if (!sale.invoice) return 'invoice'
  return sale.isPaid ? null : 'pay'
}

export const STAGE_PICTURES: Record<Stage, PictureName> = { order: 'clipboard', ship: 'truck', invoice: 'papers', pay: 'coins' }

/** Runs one save at a time, says how it went, and loads the page's data again. */
function useSave(t: TranslateFn, reload: () => Promise<void>) {
  const [isBusy, setBusy] = React.useState(false)
  const { runMutation, retryLastMutation } = useGuardedMutation({ contextId: 'flexmatica-setup' })
  const save = async (work: () => Promise<void>, saved: string, kind: string, payload: Record<string, unknown>) => {
    setBusy(true)
    try {
      await runMutation({ operation: work, context: { formId: 'flexmatica-setup', resourceKind: kind, retryLastMutation }, mutationPayload: payload })
      flash(saved, 'success')
    } catch (error) {
      flash(error instanceof Error && error.message && !error.message.startsWith('[internal]') ? error.message : t('app.errors.failed', 'Something went wrong. Please try again.'), 'error')
    } finally {
      await reload()
      setBusy(false)
    }
  }
  return { isBusy, save }
}

function Labeled({ label, children }: { label: string; children: (id: string) => React.ReactNode }) {
  const id = React.useId()
  return <div className="space-y-1.5"><label htmlFor={id} className="block text-sm font-medium">{label}</label>{children(id)}</div>
}

type SaleStepProps = {
  guide: SetupGuide
  reload: () => Promise<void>
  moves: Moves
  isShippingSkipped: boolean
  skipShipping: () => void
  goTo: (step: 'product' | 'customer') => void
}

export function SaleStep({ guide, reload, moves, isShippingSkipped, skipShipping, goTo }: SaleStepProps) {
  const t = useT()
  const locale = useLocale()
  const { sale, scope } = guide
  const { isBusy, save } = useSave(t, reload)
  const stage = stageOf(sale, isShippingSkipped)
  const money = (amount: string) => formatMoney(amount, sale?.currency ?? 'USD', locale)

  const startOver = () => save(async () => { await send('PUT', '/api/flexmatica/setup', { orderId: null }) }, t('flexmatica.guide.sale.ready', 'Ready for the next sale.'), 'flexmatica.setup', { orderId: null })
  const ship = (made: SetupSale) => save(async () => {
    await create('/api/sales/shipments', {
      ...scope,
      orderId: made.orderId,
      statusEntryId: await statusId('shipment', 'shipped'),
      shippedAt: new Date().toISOString(),
      items: made.lines.map(({ id, quantity }) => ({ orderLineId: id, quantity: Number(quantity) })),
    })
  }, t('flexmatica.guide.sale.shipped', 'Marked as shipped.'), 'sales.shipment', { orderId: made.orderId })
  const invoice = (made: SetupSale) => save(async () => {
    await create('/api/invoicing/invoices', { orderId: made.orderId, today: toDay(new Date()) })
  }, t('flexmatica.guide.sale.invoiced', 'The invoice is ready.'), 'sales.invoice', { orderId: made.orderId })
  const pay = (made: SetupSale, amount: number) => save(async () => {
    await create('/api/sales/payments', { ...scope, orderId: made.orderId, amount, capturedAmount: amount, currencyCode: made.currency, receivedAt: new Date().toISOString() })
  }, t('flexmatica.guide.sale.paid', 'The payment is saved.'), 'sales.payment', { orderId: made.orderId, amount })

  const names: Record<Stage, string> = {
    order: t('flexmatica.guide.sale.order', 'The customer orders'),
    ship: t('flexmatica.guide.sale.ship', 'The goods leave'),
    invoice: t('flexmatica.guide.sale.invoice', 'You send the invoice'),
    pay: t('flexmatica.guide.sale.pay', 'The customer pays'),
  }
  const goods = sale?.lines.map(({ name, quantity }) => `${formatQuantity(quantity, locale)} × ${name ?? ''}`).join(', ') ?? ''

  /** What happened in a part that is finished. */
  const result = (part: Stage): React.ReactNode => {
    if (!sale) return null
    if (part === 'order') return <><Link className="underline underline-offset-4" href={`/backend/sales/orders/${sale.orderId}`}>{t('flexmatica.guide.sale.orderNumber', 'Order {number}', { number: sale.number })}</Link> · {goods} · {money(sale.total)}</>
    if (part === 'ship') {
      const left = sale.lines.find((line) => line.onHand)?.onHand
      if (!sale.isShipped) return t('flexmatica.guide.sale.nothingToShip', 'Nothing to ship.')
      return left ? t('flexmatica.guide.sale.left', 'Shipped. You now have {quantity} left in stock.', { quantity: formatQuantity(left, locale) }) : t('flexmatica.guide.sale.shippedDone', 'Shipped.')
    }
    if (part === 'invoice' && sale.invoice) return <Link className="underline underline-offset-4" href={`/invoices/${sale.invoice.id}/print`} target="_blank">{t('flexmatica.guide.sale.invoiceNumber', 'Open invoice {number}', { number: sale.invoice.number })}</Link>
    return Number(sale.due) > 0 ? t('flexmatica.guide.sale.stillDue', '{amount} is still open.', { amount: money(sale.due) }) : t('flexmatica.guide.sale.allPaid', 'Paid in full.')
  }

  const now = (part: Stage): React.ReactNode => {
    if (part === 'order') return <OrderPart guide={guide} isBusy={isBusy} save={save} goTo={goTo} />
    if (!sale) return null
    if (part === 'ship') {
      return (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">{t('flexmatica.guide.sale.shipText', 'Pack {goods} and hand it over. Your stock goes down when you mark it as shipped.', { goods })}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={isBusy} onClick={() => { void ship(sale) }}>{t('flexmatica.guide.sale.shipButton', 'Mark as shipped')}</Button>
            <Button type="button" variant="ghost" disabled={isBusy} onClick={skipShipping}>{t('flexmatica.guide.sale.noShipping', 'There is nothing to ship')}</Button>
          </div>
        </div>
      )
    }
    if (part === 'invoice') {
      return (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">{t('flexmatica.guide.sale.invoiceText', 'The invoice takes everything from the order. You can print it or save it as a PDF.')}</p>
          <Button type="button" disabled={isBusy} onClick={() => { void invoice(sale) }}>{t('flexmatica.guide.sale.invoiceButton', 'Make the invoice')}</Button>
        </div>
      )
    }
    return <PaymentPart sale={sale} isBusy={isBusy} pay={(amount) => { void pay(sale, amount) }} />
  }

  const isPast = (part: Stage) => !stage || STAGES.indexOf(part) < STAGES.indexOf(stage)
  return (
    <>
      <ol className="divide-y rounded-lg border">
        {STAGES.map((part) => {
          const isNow = part === stage
          const Icon = isPast(part) ? CheckCircle2 : isNow ? CircleDot : Circle
          return (
            <li key={part} className="flex gap-3 p-4" aria-current={isNow ? 'step' : undefined}>
              <Icon className={`mt-0.5 size-5 shrink-0 ${isPast(part) ? 'text-status-success-icon' : isNow ? 'text-foreground' : 'text-muted-foreground'}`} aria-hidden="true" />
              <div className="min-w-0 flex-1 space-y-2">
                <h3 className={`text-sm font-medium ${isPast(part) || isNow ? '' : 'text-muted-foreground'}`}>{names[part]}</h3>
                {isPast(part) ? <p className="text-sm text-muted-foreground">{result(part)}</p> : null}
                {isNow ? now(part) : null}
              </div>
            </li>
          )
        })}
      </ol>
      <StepButtons back={moves.back}>
        {stage ? null : <Button type="button" variant="outline" disabled={isBusy} onClick={() => { void startOver() }}>{t('flexmatica.guide.sale.another', 'Go through another sale')}</Button>}
        <Button type="button" variant={stage ? 'ghost' : 'default'} disabled={isBusy} onClick={moves.next}>{stage ? t('flexmatica.guide.sale.later', 'Do this later') : t('flexmatica.guide.continue', 'Continue')}</Button>
      </StepButtons>
    </>
  )
}

type Save = ReturnType<typeof useSave>['save']

function OrderPart({ guide: { customers, products, currencies, scope }, isBusy, save, goTo }: { guide: SetupGuide; isBusy: boolean; save: Save; goTo: SaleStepProps['goTo'] }) {
  const t = useT()
  const locale = useLocale()
  const keyOf = (product: SetupGuide['products'][number]) => product.variantId ?? product.productId
  const priceOf = (product: SetupGuide['products'][number] | undefined) => (product?.price ? payablePrice(product.price.amount) : '')
  const [customerId, setCustomer] = React.useState(customers[0]?.id ?? '')
  const [productKey, setProduct] = React.useState(products[0] ? keyOf(products[0]) : '')
  const [quantity, setQuantity] = React.useState('1')
  const [price, setPrice] = React.useState(priceOf(products[0]))
  const made = React.useRef<string | undefined>(undefined)
  const product = products.find((item) => keyOf(item) === productKey)
  const currency = product?.price?.currency ?? currencies.base ?? ''

  if (!customers.length || !products.length) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">{t('flexmatica.guide.sale.missing', 'A sale needs a product and a customer. Add those first, then come back here.')}</p>
        <div className="flex flex-wrap gap-2">
          {products.length ? null : <Button type="button" variant="outline" onClick={() => goTo('product')}>{t('flexmatica.guide.product.title', 'Add something you sell')}</Button>}
          {customers.length ? null : <Button type="button" variant="outline" onClick={() => goTo('customer')}>{t('flexmatica.guide.customer.title', 'Add a customer')}</Button>}
        </div>
      </div>
    )
  }

  const count = numberFrom(quantity)
  const each = numberFrom(price)
  const isReady = Boolean(product && customerId && currency) && count !== null && count > 0 && each !== null && each >= 0
  const onSubmit = () => {
    if (!product || !isReady) return
    void save(async () => {
      made.current ??= await create('/api/sales/orders', {
        ...scope,
        customerEntityId: customerId,
        currencyCode: currency,
        lines: [{ kind: 'product', productId: product.productId, ...(product.variantId ? { productVariantId: product.variantId } : {}), name: product.name, quantity: count, currencyCode: currency, unitPriceNet: each, taxRate: Number(product.taxRate ?? 0) }],
      })
      const confirmed = await statusId('order', 'confirmed')
      if (confirmed) await send('PUT', '/api/sales/orders', { id: made.current, statusEntryId: confirmed })
      await send('PUT', '/api/flexmatica/setup', { orderId: made.current })
    }, t('flexmatica.guide.sale.ordered', 'The order is saved.'), 'sales.order', { customerId, productKey })
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Labeled label={t('flexmatica.guide.sale.fields.customer', 'Customer')}>
        {(id) => (
          <Select value={customerId} onValueChange={setCustomer} disabled={isBusy}>
            <SelectTrigger id={id}><SelectValue /></SelectTrigger>
            <SelectContent>{customers.map(({ id: value, name }) => <SelectItem key={value} value={value}>{name}</SelectItem>)}</SelectContent>
          </Select>
        )}
      </Labeled>
      <Labeled label={t('flexmatica.guide.sale.fields.product', 'What they buy')}>
        {(id) => (
          <Select value={productKey} onValueChange={(next) => { setProduct(next); setPrice(priceOf(products.find((item) => keyOf(item) === next))) }} disabled={isBusy}>
            <SelectTrigger id={id}><SelectValue /></SelectTrigger>
            <SelectContent>{products.map((item) => <SelectItem key={keyOf(item)} value={keyOf(item)}>{item.name}</SelectItem>)}</SelectContent>
          </Select>
        )}
      </Labeled>
      <Labeled label={t('flexmatica.guide.sale.fields.quantity', 'How many')}>
        {(id) => <Input id={id} inputMode="decimal" value={quantity} disabled={isBusy} onChange={(event) => setQuantity(event.target.value)} />}
      </Labeled>
      <Labeled label={t('flexmatica.guide.sale.fields.price', 'Price for one, before tax ({currency})', { currency })}>
        {(id) => <Input id={id} inputMode="decimal" value={price} disabled={isBusy} onChange={(event) => setPrice(event.target.value)} />}
      </Labeled>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <Button type="button" disabled={isBusy || !isReady} onClick={onSubmit}>{t('flexmatica.guide.sale.orderButton', 'Make the order')}</Button>
        {product?.onHand ? <span className="text-sm text-muted-foreground">{t('flexmatica.guide.product.inStock', '{quantity} in stock', { quantity: formatQuantity(product.onHand, locale) })}</span> : null}
      </div>
    </div>
  )
}

/** 24.5000 as 24.5: the price without the zeros the database adds. */
const payablePrice = (amount: string): string => (amount.includes('.') ? amount.replace(/0+$/, '').replace(/\.$/, '') : amount)

function PaymentPart({ sale, isBusy, pay }: { sale: SetupSale; isBusy: boolean; pay: (amount: number) => void }) {
  const t = useT()
  const [amount, setAmount] = React.useState(payableAmount(sale.due, sale.currency))
  const value = numberFrom(amount)
  return (
    <div className="space-y-3">
      <Labeled label={t('flexmatica.guide.sale.fields.amount', 'How much came in ({currency})', { currency: sale.currency })}>
        {(id) => <Input id={id} className="max-w-48" inputMode="decimal" value={amount} disabled={isBusy} onChange={(event) => setAmount(event.target.value)} />}
      </Labeled>
      <Button type="button" disabled={isBusy || value === null || value <= 0} onClick={() => value && pay(value)}>{t('flexmatica.guide.sale.payButton', 'Save the payment')}</Button>
    </div>
  )
}
