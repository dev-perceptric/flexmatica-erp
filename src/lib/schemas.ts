import { z } from 'zod'
import { compareDecimals, countDecimalPlaces, decimalToString, isDecimalInput } from '@open-mercato/shared/lib/decimal'

const MAX_AMOUNT = '1000000000'

/** A decimal typed by a person or sent by the API, kept as text so no cent is lost. */
export const decimal = (places: number, { positive = false } = {}) =>
  z.union([z.string().trim().min(1), z.number()])
    .refine(isDecimalInput)
    .transform((value) => decimalToString(value))
    .refine((value) => compareDecimals(value, '0') >= (positive ? 1 : 0) && compareDecimals(value, MAX_AMOUNT) <= 0 && countDecimalPlaces(value) <= places)

/** Text someone may leave empty. Empty is saved as nothing. */
export const text = (max: number) => z.string().trim().max(max).transform((value) => value || null).nullish()
