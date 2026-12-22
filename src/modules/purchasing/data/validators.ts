import { z } from 'zod'
import { compareDecimals, countDecimalPlaces, decimalToString, isDecimalInput } from '@open-mercato/shared/lib/decimal'

const MAX_AMOUNT = '1000000000'

/** A decimal typed by a person or sent by the API, kept as text so no cent is lost. */
const decimal = (places: number, { positive = false } = {}) =>
  z.union([z.string().trim().min(1), z.number()])
    .refine(isDecimalInput)
    .transform((value) => decimalToString(value))
    .refine((value) => compareDecimals(value, '0') >= (positive ? 1 : 0) && compareDecimals(value, MAX_AMOUNT) <= 0 && countDecimalPlaces(value) <= places)

const quantity = decimal(4, { positive: true })
const cost = decimal(6)
const amount = decimal(4)
const taxRate = decimal(4).refine((value) => compareDecimals(value, '100') <= 0)
const exchangeRate = decimal(12, { positive: true })
const currency = z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/)
const day = z.iso.date()
const text = (max: number) => z.string().trim().max(max).transform((value) => value || null).nullish()
const customFields = z.record(z.string().max(120), z.unknown()).optional()

export const idSchema = z.strictObject({ id: z.uuid() })

const supplierFields = {
  name: z.string().trim().min(1).max(200),
  contactName: text(200),
  email: z.union([z.literal('').transform(() => null), z.email().max(320)]).nullish(),
  phone: text(60),
  address: text(1000),
  taxId: text(60),
  paymentDetails: text(1000),
  notes: text(4000),
  currencyCode: z.union([z.literal('').transform(() => null), currency]).nullish(),
  paymentTermsDays: z.coerce.number().int().min(0).max(365).default(30),
  isActive: z.boolean().default(true),
  customFields,
}
export const supplierCreateSchema = z.strictObject(supplierFields)
export const supplierUpdateSchema = z.strictObject({ id: z.uuid(), ...supplierFields })
export type SupplierInput = z.infer<typeof supplierCreateSchema>

const orderLineSchema = z
  .strictObject({
    /** Send the id of a line that is already on the order to keep what was received and billed on it. */
    id: z.uuid().optional(),
    variantId: z.uuid().nullish(),
    name: text(300),
    quantity,
    unitCost: cost,
    taxRate: taxRate.default('0'),
  })
  .refine((line) => line.variantId || line.name, { path: ['name'] })

const orderFields = {
  supplierId: z.uuid(),
  currencyCode: currency.optional(),
  exchangeRate: exchangeRate.optional(),
  expectedOn: day.nullish(),
  shipping: amount.default('0'),
  note: text(4000),
  lines: z.array(orderLineSchema).min(1).max(500),
  customFields,
}
export const orderCreateSchema = z.strictObject(orderFields)
export const orderUpdateSchema = z.strictObject({ id: z.uuid(), ...orderFields })
export type OrderInput = z.infer<typeof orderCreateSchema>

export const receiptCreateSchema = z.strictObject({
  orderId: z.uuid(),
  warehouseId: z.uuid(),
  locationId: z.uuid(),
  note: text(2000),
  lines: z
    .array(z.strictObject({
      orderLineId: z.uuid(),
      quantity,
      lotNumber: text(120),
      expiresOn: day.nullish(),
      serialNumbers: z.array(z.string().trim().min(1).max(120)).max(1000).optional(),
    }))
    .min(1)
    .max(500),
})
export type ReceiptInput = z.infer<typeof receiptCreateSchema>

const billFields = {
  supplierId: z.uuid(),
  supplierReference: text(120),
  currencyCode: currency.optional(),
  exchangeRate: exchangeRate.optional(),
  billedOn: day,
  dueOn: day.optional(),
  note: text(4000),
  lines: z
    .array(z.strictObject({
      id: z.uuid().optional(),
      orderLineId: z.uuid().nullish(),
      kind: z.enum(['item', 'shipping']).default('item'),
      name: z.string().trim().min(1).max(300),
      quantity,
      unitCost: cost,
      taxRate: taxRate.default('0'),
    }))
    .min(1)
    .max(500),
}
export const billCreateSchema = z.strictObject({ orderId: z.uuid().nullish(), ...billFields })
export const billUpdateSchema = z.strictObject({ id: z.uuid(), ...billFields })
export type BillInput = z.infer<typeof billCreateSchema>

export const billPaySchema = z.strictObject({ id: z.uuid(), amount: decimal(4, { positive: true }), paidOn: day, reference: text(200) })
export const billUnpaySchema = z.strictObject({ id: z.uuid(), paymentId: z.uuid() })

export const costSetSchema = z.strictObject({ variantId: z.uuid(), unitCost: cost })
