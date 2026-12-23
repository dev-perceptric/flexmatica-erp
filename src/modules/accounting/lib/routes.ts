import { NextResponse } from 'next/server'
import { z } from 'zod'
import { formatCsvCell } from '@open-mercato/shared/lib/crud/exporters'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import type { Scope } from '../../../lib/commandScope'
import { baseCurrencyOf } from '../../../lib/currency'
import { answer, companyOf, errorSchema, queryOf, type Visit } from '../../../lib/http'
import { today } from '../../../lib/lists'
import type { Settings, Statement } from '../types'
import { refreshBooks } from './post'
import { readSettings } from './settings'
import { columnLabel, type Ask } from './statements'

export type Books = { visit: Visit; scope: Scope; settings: Settings; currency: string; waiting: number; ask: Ask }

/** The books of the chosen company, or a clear answer when accounting is not on yet. `fresh` adds what is new first. */
export async function openBooks(visit: Visit, { fresh = false } = {}): Promise<Books> {
  const scope = companyOf(visit)
  const { container } = visit.ctx
  const [settings, currency] = await Promise.all([readSettings(container, scope), baseCurrencyOf(container, scope)])
  if (!settings || !currency) throw new CrudHttpError(422, { error: visit.translate('accounting.errors.notStarted', 'Turn accounting on first.'), code: 'not_started' })
  const { waiting } = fresh ? await refreshBooks(container, scope) : { waiting: 0 }
  return { visit, scope, settings, currency, waiting, ask: { ctx: container, scope, currency, yearStartMonth: settings.yearStartMonth, translate: visit.translate } }
}

export const formatSchema = { format: z.enum(['json', 'csv']).default('json') }
const LONGEST_PERIOD = 3660 * 24 * 60 * 60 * 1000
const dates = { from: z.iso.date(), to: z.iso.date() }
export const periodQuery = <Extra extends z.ZodRawShape>(extra: Extra) =>
  z.object({ ...formatSchema, ...dates, ...extra }).refine((query) => {
    const { from, to } = query as unknown as { from: string; to: string }
    return from <= to && Date.parse(to) - Date.parse(from) <= LONGEST_PERIOD
  }, { path: ['to'] })

function csvOf(name: string, { currency, columns, rows }: Statement): Response {
  const hasDays = rows.some((row) => row.day)
  const lines = [
    ['', ...(hasDays ? [''] : []), ...columns.map((column) => `${columnLabel(column)} (${currency})`)],
    ...rows.map((row) => [row.label, ...(hasDays ? [row.day ?? ''] : []), ...columns.map((_, index) => (row.values[index] === null || row.values[index] === undefined ? '' : Number(row.values[index])))]),
  ]
  // The mark at the start makes Excel read accents correctly.
  return new Response(`\uFEFF${lines.map((cells) => cells.map((cell) => (cell === '' ? '' : formatCsvCell(cell))).join(',')).join('\r\n')}\r\n`, {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${name}-${today()}.csv"`, 'cache-control': 'no-store' },
  })
}

/** One statement as a route: the page asks for JSON, the download button for a CSV file. */
export function statementRoute<S extends z.ZodType<{ format: 'json' | 'csv' }>>(name: string, summary: string, schema: S, build: (books: Books, query: z.output<S>) => Promise<Statement>) {
  const GET = (req: Request) => answer(req, async (visit) => {
    const query = schema.parse(queryOf(req))
    const books = await openBooks(visit, { fresh: true })
    const statement = await build(books, query)
    if (books.waiting) statement.notes.unshift({ text: visit.translate('accounting.notes.waiting', '{count} documents are still being added to the books. These numbers will change.', { count: books.waiting }) })
    return query.format === 'csv' ? csvOf(name, statement) : NextResponse.json(statement)
  })
  const kinds = z.record(z.string(), z.unknown())
  const openApi: OpenApiRouteDoc = {
    tag: 'Accounting',
    summary,
    methods: {
      GET: {
        summary,
        query: schema,
        responses: [{ status: 200, description: 'The statement, or a CSV file with `format=csv`', schema: z.object({ currency: z.string(), columns: z.array(kinds), rows: z.array(kinds), notes: z.array(kinds) }) }],
        errors: [{ status: 422, description: 'Accounting is not on for this company', schema: errorSchema }],
      },
    },
  }
  return { GET, openApi }
}

export const VIEW = { requireAuth: true, requireFeatures: ['accounting.view'] }
export const POST_ENTRIES = { requireAuth: true, requireFeatures: ['accounting.post'] }
export const MANAGE = { requireAuth: true, requireFeatures: ['accounting.manage'] }
