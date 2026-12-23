import { compareDecimals, isZeroDecimal, sumDecimals } from '@open-mercato/shared/lib/decimal'
import { z } from 'zod'
import { decimal, text } from '../../../lib/schemas'
import { MAX_BANK_LINES, ROLES } from '../types'

export const day = z.iso.date()
export const idSchema = z.object({ id: z.uuid() })
const month = z.number().int().min(1).max(12)

export const startSchema = z.object({ startDay: day, yearStartMonth: month.default(1), claimsTax: z.boolean().default(true) })
export type StartInput = z.infer<typeof startSchema>

export const settingsSchema = z.object({
  startDay: day,
  yearStartMonth: month,
  accounts: z.partialRecord(z.enum(ROLES), z.uuid()),
  methodAccounts: z.record(z.uuid(), z.uuid()),
})
export type SettingsInput = z.infer<typeof settingsSchema>

const accountFields = {
  name: z.string().trim().min(1).max(200),
  number: z.string().trim().regex(/^\d{3,10}$/),
  currency: z.string().trim().regex(/^[A-Z]{3}$/).nullish(),
}
export const accountCreateSchema = z.object({ ...accountFields, typeId: z.uuid(), number: accountFields.number.optional() })
export const accountUpdateSchema = z.object({ id: z.uuid(), ...accountFields })
export type AccountCreateInput = z.infer<typeof accountCreateSchema>
export type AccountUpdateInput = z.infer<typeof accountUpdateSchema>

const entryLine = z.object({
  accountId: z.uuid(),
  debit: decimal(4).default('0'),
  credit: decimal(4).default('0'),
  /** For an account that is kept in another currency: the same amount in that currency. */
  foreign: decimal(4, { positive: true }).nullish(),
}).refine(({ debit, credit }) => isZeroDecimal(debit) !== isZeroDecimal(credit))
export const entrySchema = z.object({
  day,
  number: text(100),
  description: z.string().trim().min(1).max(500),
  opening: z.boolean().default(false),
  lines: z.array(entryLine).min(2).max(200),
}).refine(({ lines }) => compareDecimals(sumDecimals(lines.map((line) => line.debit)), sumDecimals(lines.map((line) => line.credit))) === 0, { path: ['lines'] })
export type EntryInput = z.infer<typeof entrySchema>

export const reverseSchema = z.object({ id: z.uuid(), day, description: text(500) })
export const monthsSchema = z.object({ id: z.uuid() })

const signed = z.union([z.string().trim().min(1), z.number()]).transform(String).refine((value) => /^-?\d{1,12}(\.\d{1,4})?$/.test(value) && Number(value) !== 0)
export const importSchema = z.object({
  accountId: z.uuid(),
  lines: z.array(z.object({ day, amount: signed, description: z.string().trim().max(500), reference: z.string().trim().max(200).nullish() })).min(1).max(MAX_BANK_LINES),
})
export type ImportInput = z.infer<typeof importSchema>
export const bankLineSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('match'), id: z.uuid(), entryLineIds: z.array(z.uuid()).min(1).max(100) }),
  z.object({ action: z.literal('record'), id: z.uuid(), accountId: z.uuid(), description: text(500) }),
  z.object({ action: z.literal('ignore'), id: z.uuid() }),
  z.object({ action: z.literal('reopen'), id: z.uuid() }),
])
export type BankLineInput = z.infer<typeof bankLineSchema>
export const clearSchema = z.object({ accountId: z.uuid() })

export const billAccountsSchema = z.object({
  id: z.uuid(),
  lines: z.array(z.object({ billLineId: z.uuid(), accountId: z.uuid() })).min(1).max(500),
})
export type BillAccountsInput = z.infer<typeof billAccountsSchema>
