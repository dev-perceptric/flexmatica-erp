"use client"

import * as React from 'react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import type { CrudField } from '@open-mercato/ui/backend/CrudForm'
import type { SetupGuide } from '../../types'
import { Added } from './Added'
import { codeFrom, createOrChange, randomCode, send, textFrom } from './save'
import { StepForm, type Moves } from './StepForm'

export function PlaceStep({ guide: { place, scope }, reload, moves }: { guide: SetupGuide; reload: () => Promise<void>; moves: Moves }) {
  const t = useT()
  const made = React.useRef<{ warehouse?: string; code?: string }>({})
  const { warehouse, shelf } = place

  const fields = React.useMemo<CrudField[]>(() => [
    ...(warehouse ? [] : [{ id: 'name', type: 'text' as const, label: t('flexmatica.guide.place.warehouse', 'Name of the place'), required: true }]),
    { id: 'shelf', type: 'text', label: t('flexmatica.guide.place.shelf', 'Name of the first shelf'), description: t('flexmatica.guide.place.shelfHint', 'A short code that you can also write on the shelf itself.'), required: true },
  ], [t, warehouse])

  if (warehouse && shelf) {
    return <Added href="/backend/wms/warehouses" moves={moves} items={[{ id: warehouse.id, name: warehouse.name, detail: t('flexmatica.guide.place.shelfNamed', 'Shelf {code}', { code: shelf.code }) }]} />
  }

  const save = async (values: Record<string, unknown>) => {
    const name = textFrom(values.name)
    made.current.code ??= `${codeFrom(name) || 'WH'}-${randomCode()}`
    const warehouseId = warehouse?.id ?? await createOrChange('/api/wms/warehouses', made.current.warehouse, {
      ...scope, name, code: made.current.code, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, isActive: true, isPrimary: true,
    })
    if (!warehouse) made.current.warehouse = warehouseId
    await send('POST', '/api/wms/locations', { ...scope, warehouseId, code: textFrom(values.shelf), type: 'bin', isActive: true })
  }

  return (
    <StepForm
      fields={fields}
      initialValues={{ name: t('flexmatica.guide.place.mainWarehouse', 'Main warehouse'), shelf: 'A1' }}
      save={save}
      onSaved={async () => { await reload(); moves.next() }}
      moves={moves}
    />
  )
}
