/** Reads the files banks let people download. It runs in the browser, so the file itself never leaves the computer. */

export type FileLine = { day: string; amount: string; description: string; reference: string | null }
export type DateOrder = 'ymd' | 'dmy' | 'mdy'
/** Which column holds what. Banks use one column with a sign, or one for money in and one for money out. */
export type Mapping = {
  day: number
  amount: number | null
  moneyIn: number | null
  moneyOut: number | null
  description: number[]
  reference: number | null
  dateOrder: DateOrder
  /** Credit cards often show what you spent as a positive number. */
  flip: boolean
}
export type Sheet = { kind: 'sheet'; headers: string[]; rows: string[][]; mapping: Mapping }
export type Statement = { kind: 'statement'; lines: FileLine[] }

/** Older banking software doesn't save as UTF-8. */
export function decodeFile(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

export function readBankFile(text: string, usualOrder: DateOrder = 'mdy'): Sheet | Statement | null {
  if (/<STMTTRN>/i.test(text)) {
    const lines = readOfx(text)
    return lines.length ? { kind: 'statement', lines } : null
  }
  return readSheet(text, usualOrder)
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ' }
const unescape = (text: string): string => text.replace(/&(#\d+|\w+);/g, (whole, name: string) => (name.startsWith('#') ? String.fromCodePoint(Number(name.slice(1))) : ENTITIES[name.toLowerCase()] ?? whole))

/** OFX and QFX. Old files leave out the closing tags, so a value ends at the next tag or at the end of its line. */
function readOfx(text: string): FileLine[] {
  return text.split(/<STMTTRN>/i).slice(1).flatMap((part) => {
    const body = part.split(/<\/STMTTRN>/i)[0]
    const value = (tag: string): string => unescape(new RegExp(`<${tag}>([^<\\r\\n]*)`, 'i').exec(body)?.[1] ?? '').trim()
    const posted = /^(\d{4})(\d{2})(\d{2})/.exec(value('DTPOSTED'))
    const amount = readAmount(value('TRNAMT'), value('TRNAMT').includes(',') ? ',' : '.')
    if (!posted || !amount) return []
    const description = [...new Set([value('NAME') || value('PAYEE'), value('MEMO')].filter(Boolean))].join(' ')
    return [{ day: `${posted[1]}-${posted[2]}-${posted[3]}`, amount, description, reference: value('FITID') || null }]
  })
}

/** Splits text into rows and cells. Cells between quotes can hold the separator and line breaks. */
export function splitCells(text: string, separator: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const endCell = () => { row.push(cell.trim()); cell = '' }
  const endRow = () => { endCell(); if (row.some(Boolean)) rows.push(row); row = [] }
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at]
    if (quoted) {
      if (char === '"' && text[at + 1] === '"') { cell += '"'; at += 1 } else if (char === '"') quoted = false
      else cell += char
    } else if (char === '"' && !cell.trim()) { quoted = true; cell = '' } else if (char === separator) endCell()
    else if (char === '\n') endRow()
    else if (char !== '\r') cell += char
  }
  endRow()
  return rows
}

const DAY = /^(\d{1,4})[./\-\s](\d{1,2})[./\-\s](\d{2,4})(?=$|[T\s])/

export function readDay(text: string, order: DateOrder): string | null {
  const compact = /^(20\d{2})(\d{2})(\d{2})$/.exec(text)
  const parts = compact ?? DAY.exec(text.replace(/\s+/g, ' ').trim())
  if (!parts) return null
  const [first, second, third] = parts.slice(1).map(Number)
  const [year, month, day] = parts[1].length === 4 ? [first, second, third] : order === 'mdy' ? [third, first, second] : order === 'dmy' ? [third, second, first] : [first, second, third]
  const full = year < 100 ? 2000 + year : year
  const date = new Date(Date.UTC(full, month - 1, day))
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day && full >= 1990 && full < 2100 ? date.toISOString().slice(0, 10) : null
}

/** "1.234,56", "1,234.56", "(12.00)", "12.00-" and "-$1 234.50" are all amounts. */
const AMOUNT = /^[(\-+−]?\s*(?:[A-Z]{3}|[^\d\s(\-+.,A-Za-z]{1,3})?\s*[-−]?\d[\d.,'’\s]*\)?\s*[-−]?\s*(?:[A-Z]{3}|[^\d\s)\-.,A-Za-z]{1,3}|zł|kr)?$/
export function readAmount(text: string, point: '.' | ','): string | null {
  const trimmed = text.trim()
  if (!AMOUNT.test(trimmed)) return null
  const negative = /[-−(]/.test(trimmed)
  const digits = trimmed.replace(point === '.' ? /[^\d.]/g : /[^\d,]/g, '').replace(',', '.')
  if (!/^\d+(\.\d*)?$/.test(digits)) return null
  const [whole, part = ''] = digits.split('.')
  const value = `${whole.replace(/^0+(?=\d)/, '')}${part ? `.${part.slice(0, 4)}` : ''}`
  return Number(value) === 0 ? null : `${negative ? '-' : ''}${value}`
}

/** Whether a column writes 1.234,56 or 1,234.56. One clear amount decides for all of them. */
export function pointOf(values: string[]): '.' | ',' {
  const clean = values.map((value) => value.replace(/[^\d.,]/g, ''))
  for (const value of clean) {
    const [dot, comma] = [value.lastIndexOf('.'), value.lastIndexOf(',')]
    if (dot >= 0 && comma >= 0) return dot > comma ? '.' : ','
    const last = Math.max(dot, comma)
    if (last < 0) continue
    // Three digits after the only separator can be thousands. Anything else can't.
    if (value.length - last - 1 !== 3) return dot > comma ? '.' : ','
    if (value.indexOf(value[last]) !== last) return value[last] === '.' ? ',' : '.'
  }
  const only = clean.find((value) => /[.,]/.test(value))
  return only?.includes(',') ? '.' : only ? ',' : '.'
}

/** Words for the columns, as banks write them in the languages we support. */
const WORDS = {
  day: /date|datum|buchungstag|valuta|wertstellung|fecha|data|거래일|날짜|일자|일시/i,
  amount: /amount|betrag|umsatz|importe|monto|cantidad|kwota|금액/i,
  moneyIn: /credit|deposit|paid in|money in|haben|gutschrift|abono|ingreso|haber|uznania|wpływ|wpłat|입금/i,
  moneyOut: /debit|withdraw|paid out|money out|soll|lastschrift|cargo|debe|retiro|obciążenia|wydat|wypłat|출금|찾으신/i,
  balance: /balance|saldo|잔액/i,
  description: /description|details|payee|memo|narrative|text|verwendungszweck|empfänger|begünstigter|auftraggeber|zahlungsempfänger|name|concepto|descripci|beneficiario|opis|tytuł|nadawca|odbiorca|kontrahent|적요|내용|거래처|기재/i,
  reference: /reference|transaction id|fitid|referenz|referencia|numer transakcji|거래번호/i,
}

function readSheet(text: string, usualOrder: DateOrder): Sheet | null {
  const clean = text.replace(/^\uFEFF/, '').replace(/^sep=.\r?\n/i, '')
  const isDay = (cell: string) => readDay(cell, 'dmy') !== null || readDay(cell, 'mdy') !== null
  const isAmount = (cell: string) => !isDay(cell) && (readAmount(cell, '.') !== null || readAmount(cell, ',') !== null)
  const isLine = (row: string[]) => row.some(isDay) && row.some(isAmount)

  // The right separator is the one that gives the most rows with a day and an amount.
  const best = [',', ';', '\t', '|'].map((separator) => {
    const rows = splitCells(clean, separator)
    return { rows, good: rows.filter(isLine).length, width: Math.max(0, ...rows.filter(isLine).map((row) => row.length)) }
  }).sort((left, right) => right.good - left.good || right.width - left.width)[0]
  if (!best.good) return null

  // Many files start with the name of the account and other details.
  const first = best.rows.findIndex(isLine)
  const header = best.rows.slice(0, first).reverse().find((row) => row.length >= 2 && row.filter(Boolean).length >= 2 && !row.some(isDay)) ?? []
  const rows = best.rows.slice(first).filter(isLine)
  const headers = Array.from({ length: best.width }, (_, index) => header[index] ?? '')
  return { kind: 'sheet', headers, rows, mapping: guess(headers, rows, usualOrder, isDay, isAmount) }
}

function guess(headers: string[], rows: string[][], usualOrder: DateOrder, isDay: (cell: string) => boolean, isAmount: (cell: string) => boolean): Mapping {
  const columns = headers.map((_, index) => index)
  const share = (index: number, test: (cell: string) => boolean) => rows.filter((row) => test(row[index] ?? '')).length / rows.length
  const named = (word: RegExp, among: number[]) => among.find((index) => word.test(headers[index]))

  const days = columns.filter((index) => share(index, isDay) > 0.9)
  const day = named(WORDS.day, days) ?? days[0] ?? 0
  const numbers = columns.filter((index) => share(index, isAmount) > 0 && share(index, (cell) => !cell || isAmount(cell) || /^[\s0.,+-]+$/.test(cell)) > 0.95 && !WORDS.balance.test(headers[index]))
  const moneyIn = named(WORDS.moneyIn, numbers) ?? null
  const moneyOut = named(WORDS.moneyOut, numbers.filter((index) => index !== moneyIn)) ?? null
  const isSplit = moneyIn !== null && moneyOut !== null
  const signed = numbers.filter((index) => share(index, (cell) => /[-−(]/.test(cell)) > 0)
  const amount = isSplit ? null : named(WORDS.amount, numbers) ?? signed[0] ?? numbers[0] ?? null

  const texts = columns.filter((index) => index !== day && !numbers.includes(index) && !days.includes(index) && !WORDS.balance.test(headers[index]) && share(index, Boolean) > 0)
  const titled = texts.filter((index) => WORDS.description.test(headers[index]))
  const length = (index: number) => rows.reduce((total, row) => total + (row[index] ?? '').length, 0)
  const longest = [...texts].sort((left, right) => length(right) - length(left))[0]
  const reference = named(WORDS.reference, texts.filter((index) => !titled.includes(index))) ?? null
  return {
    day,
    amount,
    moneyIn: isSplit ? moneyIn : null,
    moneyOut: isSplit ? moneyOut : null,
    description: titled.length ? titled.slice(0, 3) : longest === undefined ? [] : [longest],
    // Some banks repeat the reference, for example the number of an invoice. Then it doesn't tell lines apart.
    reference: reference !== null && new Set(rows.map((row) => row[reference])).size === rows.length ? reference : null,
    dateOrder: orderOf(rows.map((row) => row[day] ?? ''), usualOrder),
    flip: false,
  }
}

/** A day above 12 tells which number is the day. Without one, dots mean day first, and else it's the habit of the reader. */
function orderOf(cells: string[], usual: DateOrder): DateOrder {
  const parts = cells.map((cell) => DAY.exec(cell.trim())).filter((found) => found !== null)
  if (!parts.length || parts[0][1].length === 4) return 'ymd'
  if (parts.some((found) => Number(found[1]) > 12)) return 'dmy'
  if (parts.some((found) => Number(found[2]) > 12)) return 'mdy'
  return cells[0].includes('.') ? 'dmy' : usual === 'ymd' ? 'dmy' : usual
}

/** The lines of a sheet with the chosen columns. Rows without a day or an amount are counted, so nobody misses them. */
export function linesOf({ rows }: Sheet, mapping: Mapping): { lines: FileLine[]; skipped: number } {
  const cells = (index: number | null) => (index === null ? [] : rows.map((row) => row[index] ?? ''))
  const point = pointOf([...cells(mapping.amount), ...cells(mapping.moneyIn), ...cells(mapping.moneyOut)])
  const turn = (value: string | null, negative: boolean) => (value === null ? null : negative === value.startsWith('-') ? value.replace('-', '') : `-${value.replace('-', '')}`)
  const lines = rows.flatMap((row): FileLine[] => {
    const read = (index: number | null) => (index === null ? null : readAmount(row[index] ?? '', point))
    const out = read(mapping.moneyOut)
    const signed = mapping.amount !== null ? read(mapping.amount) : read(mapping.moneyIn) ?? (out === null ? null : `-${out.replace('-', '')}`)
    const amount = mapping.flip ? turn(signed, true) : signed
    const day = readDay(row[mapping.day] ?? '', mapping.dateOrder)
    if (!day || !amount) return []
    const description = [...new Set(mapping.description.map((index) => (row[index] ?? '').replace(/\s+/g, ' ')).filter(Boolean))].join(' ').slice(0, 500)
    return [{ day, amount, description, reference: mapping.reference === null ? null : (row[mapping.reference] ?? '').slice(0, 200) || null }]
  })
  return { lines, skipped: rows.length - lines.length }
}
