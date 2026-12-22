import { decimalToString, divideDecimals, maxDecimal, minDecimal, multiplyDecimals, roundDecimal, subtractDecimals, sumDecimals, toDecimal } from '@open-mercato/shared/lib/decimal'

/** Goods from one return, with amounts as positive numbers. */
export type ReturnedItem = {
  returnId: string
  name: string | null
  sku: string | null
  unit: string | null
  quantity: string
  unitNet: string
  unitGross: string
  taxRate: string
  net: string
  gross: string
}

type Amount = { net: string; gross: string }

const HALF_CENT = '0.005'

function lineFor(item: Omit<ReturnedItem, 'returnId'>) {
  return {
    name: item.name ?? undefined,
    sku: item.sku ?? undefined,
    quantityUnit: item.unit ?? undefined,
    quantity: item.quantity,
    unitPriceNet: item.unitNet,
    unitPriceGross: item.unitGross,
    taxRate: item.taxRate,
    taxAmount: decimalToString(maxDecimal(subtractDecimals(item.gross, item.net), 0)),
    totalNetAmount: item.net,
    totalGrossAmount: item.gross,
  }
}

/** One line without a name, for a change to the order that is not a return. The screens give it a name. */
function otherLine(amount: Amount) {
  const gross = decimalToString(toDecimal(amount.gross))
  const net = decimalToString(minDecimal(maxDecimal(amount.net, 0), gross))
  const rate = toDecimal(net).eq(0) ? toDecimal(0) : roundDecimal(multiplyDecimals(divideDecimals(subtractDecimals(gross, net), net), 100), 4)
  return lineFor({ name: null, sku: null, unit: null, quantity: '1', unitNet: net, unitGross: gross, taxRate: decimalToString(rate), net, gross })
}

/** The rows of a credit note. They always add up to the amount credited. */
export function creditLines(returned: ReturnedItem[], amount: Amount) {
  const rest = {
    net: decimalToString(subtractDecimals(amount.net, sumDecimals(returned.map((item) => item.net)))),
    gross: decimalToString(subtractDecimals(amount.gross, sumDecimals(returned.map((item) => item.gross)))),
  }
  // Something was added to the order as well, so the returned goods alone would credit too much.
  if (toDecimal(rest.gross).lt(toDecimal(HALF_CENT).neg())) return [otherLine(amount)]
  const lines = returned.map(lineFor)
  return toDecimal(rest.gross).gte(HALF_CENT) ? [...lines, otherLine(rest)] : lines
}
