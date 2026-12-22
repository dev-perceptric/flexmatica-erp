import { NextResponse } from 'next/server'
import { z } from 'zod'
import { formatCsvCell } from '@open-mercato/shared/lib/crud/exporters'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { decimalToString, roundDecimal, sumDecimals } from '@open-mercato/shared/lib/decimal'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import type { Scope } from '../../../lib/commandScope'
import { baseCurrencyOf } from '../../../lib/currency'
import { answer, companyOf, errorSchema, queryOf, type Visit } from '../../../lib/http'
import { today } from '../../../lib/lists'
import type { Report } from '../types'

const ROWS_ON_A_PAGE = 1000

export type Ask<Q> = { visit: Visit; scope: Scope; currency: string; query: Q }

export const formatSchema = { format: z.enum(['json', 'csv']).default('json') }
const day = z.iso.date()
const timeZone = z.string().max(64).refine((value) => {
  try { return Boolean(new Intl.DateTimeFormat('en', { timeZone: value })) } catch { return false }
}).default('UTC')
const LONGEST_PERIOD = 3660 * 24 * 60 * 60 * 1000
/** `tz` is where the reader is, so an order placed late in the evening counts on the right day. */
export const periodSchema = <By extends [string, ...string[]]>(...by: By) =>
  z.object({ ...formatSchema, from: day, to: day, tz: timeZone, by: z.enum(by).default(by[0]) })
    .refine(({ from, to }) => from <= to && Date.parse(to) - Date.parse(from) <= LONGEST_PERIOD, { path: ['to'] })

export const sum = (values: Array<string | null | undefined>): string => decimalToString(sumDecimals(values.map((value) => value ?? '0')))
export const share = (part: string, whole: string): string | null => (Number(whole) > 0 ? decimalToString(roundDecimal(Number(part) / Number(whole), 4)) : null)

/** The company's own currency. Every amount in a report is in it, because amounts in different currencies can't be added up. */
async function currencyOrRefuse({ ctx, translate }: Visit, scope: Scope): Promise<string> {
  const currency = await baseCurrencyOf(ctx.container, scope)
  if (!currency) throw new CrudHttpError(422, { error: translate('reports.errors.noCurrency', 'Choose the main currency of your company first, in Settings under Currencies.') })
  return currency
}

function csvOf(name: string, { currency, columns, rows }: Report): Response {
  const isNumber = (kind: string) => ['money', 'unitCost', 'quantity', 'percent'].includes(kind)
  const header = columns.map(({ label, kind }) => formatCsvCell(kind === 'money' || kind === 'unitCost' ? `${label} (${currency})` : label))
  const lines = rows.map(({ values }) => columns.map(({ key, kind }) => {
    const value = values[key]
    return value === null || value === undefined ? '' : formatCsvCell(isNumber(kind) ? Number(value) : value)
  }))
  // The mark at the start makes Excel read accents correctly.
  return new Response(`\uFEFF${[header, ...lines].map((cells) => cells.join(',')).join('\r\n')}\r\n`, {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${name}-${today()}.csv"`, 'cache-control': 'no-store' },
  })
}

/** One report as a route: the page asks for JSON, the download button for a CSV file with every row. */
export function reportRoute<S extends z.ZodObject<typeof formatSchema>>(name: string, summary: string, schema: S, build: (ask: Ask<z.output<S>>) => Promise<Report>) {
  const GET = (req: Request) => answer(req, async (visit) => {
    const query = schema.parse(queryOf(req))
    const scope = companyOf(visit)
    const report = await build({ visit, scope, currency: await currencyOrRefuse(visit, scope), query })
    return query.format === 'csv' ? csvOf(name, report) : NextResponse.json({ ...report, rows: report.rows.slice(0, ROWS_ON_A_PAGE) })
  })
  const kinds = z.record(z.string(), z.unknown())
  const openApi: OpenApiRouteDoc = {
    tag: 'Reports',
    summary,
    methods: {
      GET: {
        summary,
        query: schema,
        responses: [{ status: 200, description: 'The report, or a CSV file with `format=csv`', schema: z.object({ currency: z.string(), figures: z.array(kinds), columns: z.array(kinds), rows: z.array(kinds), total: z.number(), notes: z.array(kinds) }) }],
        errors: [{ status: 422, description: 'The company has no main currency yet', schema: errorSchema }],
      },
    },
  }
  return { GET, openApi }
}
