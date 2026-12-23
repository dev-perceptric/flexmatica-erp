"use client"

import * as React from 'react'
import { useRouter } from 'next/navigation'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { SortingState } from '@tanstack/react-table'
import type { LegacyColumnDef as ColumnDef } from '@tanstack/react-table/legacy'
import { useOrganizationScopeVersion } from '@open-mercato/shared/lib/frontend/useOrganizationScope'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { DataTable } from '@open-mercato/ui/backend/DataTable'
import type { FilterDef } from '@open-mercato/ui/backend/FilterOverlay'
import type { FilterValues } from '@open-mercato/ui/backend/FilterBar'
import { RowActions, type RowActionItem } from '@open-mercato/ui/backend/RowActions'
import { ErrorMessage } from '@open-mercato/ui/backend/detail'
import { readApiResultOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { normalizeCustomFieldFilterOptions, mapCustomFieldKindToFilterType, supportsCustomFieldColumn } from '@open-mercato/ui/backend/utils/customFieldColumns'
import { useCustomFieldDefs } from '@open-mercato/ui/backend/utils/customFieldDefs'
import { Button } from '@open-mercato/ui/primitives/button'
import { PictureEmptyState } from '../pictures/PictureEmptyState'
import type { PictureName } from '../pictures/names'
import { asText } from './customFields'

const PAGE_SIZE = 50

type Row = { id: string; custom?: Record<string, unknown> }
type List<T> = { items: T[]; total: number; totalPages: number }
type Message = { title: string; description: string; actions?: React.ReactNode }

type RecordTableProps<T extends Row, L extends List<T>> = {
  title: string
  /** The first part of every key that changes should reload this list with. */
  queryKey: string
  url: string
  /** Always sent, for example to show the orders of one supplier. */
  params?: Record<string, string>
  tableId: string
  /** Set it for records with custom fields, so those can be shown as columns. */
  entityId?: string
  /** Keep this function the same between renders, with `useCallback`. */
  columns: (list: L | undefined) => ColumnDef<T>[]
  defaultSort: { id: string; desc: boolean }
  filters?: FilterDef[]
  searchPlaceholder: string
  actions?: React.ReactNode
  rowHref?: (row: T) => string
  onRowClick?: (row: T) => void
  rowActions: (row: T) => RowActionItem[]
  loadError: string
  noMatches: Message
  /** Shown when there is nothing yet, with a picture of what belongs here. */
  empty: Message & { picture: PictureName }
}

/** A list of records with search, filters, sorting, pages and custom fields. */
export function RecordTable<T extends Row, L extends List<T> = List<T>>({
  title, queryKey, url, params: fixed, tableId, entityId, columns, defaultSort, filters = [], searchPlaceholder, actions, rowHref, onRowClick, rowActions, loadError, noMatches, empty,
}: RecordTableProps<T, L>) {
  const t = useT()
  const router = useRouter()
  const scopeVersion = useOrganizationScopeVersion()
  const [search, setSearch] = React.useState('')
  const [values, setValues] = React.useState<FilterValues>({})
  const [sorting, setSorting] = React.useState<SortingState>([defaultSort])
  const [page, setPage] = React.useState(1)
  const { data: customFields } = useCustomFieldDefs(entityId ? [entityId] : [], { enabled: Boolean(entityId), keyExtras: [scopeVersion] })

  const chosen = filters.flatMap(({ id }) => (typeof values[id] === 'string' && values[id] ? [[id, values[id] as string]] : []))
  const query = new URLSearchParams({
    ...fixed,
    page: String(page),
    pageSize: String(PAGE_SIZE),
    ...(search.trim() ? { search: search.trim() } : {}),
    ...Object.fromEntries(chosen),
    ...(sorting[0] ? { sortField: sorting[0].id, sortDir: sorting[0].desc ? 'desc' : 'asc' } : {}),
  }).toString()

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: [queryKey, 'list', url, query, scopeVersion],
    queryFn: () => readApiResultOrThrow<L>(`${url}?${query}`, undefined, { errorMessage: loadError }),
    placeholderData: keepPreviousData,
  })
  const allColumns = React.useMemo(() => {
    const words = { yes: t('app.yes', 'Yes'), no: t('app.no', 'No') }
    const custom = (customFields ?? []).filter(supportsCustomFieldColumn).map<ColumnDef<T>>((field) => ({
      id: `cf_${field.key}`,
      accessorFn: (row) => row.custom?.[field.key],
      header: field.label || field.key,
      enableSorting: false,
      meta: {
        columnChooserGroup: t('ui.columnChooser.customFieldsGroup', 'Custom Fields'),
        filterType: mapCustomFieldKindToFilterType(field.kind),
        filterOptions: normalizeCustomFieldFilterOptions(field.options),
        hidden: field.listVisible === false,
        priority: 5,
        maxWidth: '220px',
      },
      cell: ({ row }) => asText(row.original.custom?.[field.key], words),
    }))
    return [...columns(data), ...custom]
  }, [columns, customFields, data, t])

  const startOver = <V,>(set: (value: V) => void) => (value: V) => { set(value); setPage(1) }

  if (error && !data) {
    return <ErrorMessage label={loadError} action={<Button type="button" variant="outline" size="sm" onClick={() => { void refetch() }}>{t('app.actions.retry', 'Try again')}</Button>} />
  }

  const message = search.trim() || chosen.length ? { ...noMatches, picture: 'loupe' as const } : empty

  return (
    <DataTable<T>
      title={title}
      titleHeadingLevel={1}
      entityId={entityId}
      extensionTableId={tableId}
      perspective={{ tableId: `${tableId}.list` }}
      columns={allColumns}
      data={data?.items ?? []}
      isLoading={isLoading}
      searchValue={search}
      onSearchChange={startOver(setSearch)}
      searchPlaceholder={searchPlaceholder}
      filters={filters}
      filterValues={values}
      onFiltersApply={startOver(setValues)}
      onFiltersClear={() => startOver(setValues)({})}
      sortable
      manualSorting
      sorting={sorting}
      onSortingChange={startOver(setSorting)}
      actions={actions}
      onRowClick={onRowClick ?? (rowHref ? (row) => router.push(rowHref(row)) : undefined)}
      rowActions={(row) => <RowActions items={rowActions(row)} />}
      emptyState={<PictureEmptyState {...message} />}
      pagination={{ page, pageSize: PAGE_SIZE, total: data?.total ?? 0, totalPages: data?.totalPages ?? 1, onPageChange: setPage }}
    />
  )
}
