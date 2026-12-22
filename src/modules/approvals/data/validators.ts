import { z } from 'zod'
import { decimal, text } from '../../../lib/schemas'

const limit = z.union([z.literal('').transform(() => null), decimal(4)]).nullable()
const amount = decimal(4)
export const kindSchema = z.enum(['sales_order', 'purchase_order'])

export const rulesSchema = z.strictObject({ salesLimit: limit, purchaseLimit: limit, allowOwn: z.boolean() })
export type RulesInput = z.infer<typeof rulesSchema>

const target = { kind: kindSchema, recordId: z.uuid() }
export const askSchema = z.strictObject({ ...target, note: text(1000) })
/** `amount` is the total the approver saw. When the order changed since, they have to look again. */
export const approveOrderSchema = z.strictObject({ ...target, amount })
export const approveSchema = z.strictObject({ id: z.uuid(), amount })
export const declineSchema = z.strictObject({ id: z.uuid(), amount, reason: text(1000) })
export const idSchema = z.strictObject({ id: z.uuid() })
export type AskInput = z.infer<typeof askSchema>
