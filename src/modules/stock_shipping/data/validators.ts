import { z } from 'zod'

export const checkSchema = z.strictObject({
  returnId: z.uuid(),
  lines: z.array(z.strictObject({ returnLineId: z.uuid(), restocked: z.string().regex(/^\d{1,12}(\.\d{1,4})?$/) })).max(1000),
})
export const reopenSchema = z.strictObject({ returnId: z.uuid() })
