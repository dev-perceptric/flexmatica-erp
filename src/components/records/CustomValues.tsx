"use client"

import * as React from 'react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { useOrganizationScopeVersion } from '@open-mercato/shared/lib/frontend/useOrganizationScope'
import { useCustomFieldDefs } from '@open-mercato/ui/backend/utils/customFieldDefs'
import { asText } from './customFields'
import { Facts } from './Facts'

/** The custom fields of a record that are filled in, with their names. */
export function CustomValues({ entityId, values }: { entityId: string; values: Record<string, unknown> }) {
  const t = useT()
  const scopeVersion = useOrganizationScopeVersion()
  const { data: fields } = useCustomFieldDefs([entityId], { keyExtras: [scopeVersion] })
  const words = { yes: t('app.yes', 'Yes'), no: t('app.no', 'No') }
  const filled = (fields ?? []).filter(({ key }) => values[key] !== null && values[key] !== undefined && values[key] !== '')
  return filled.length ? <Facts items={filled.map((field) => ({ label: field.label || field.key, value: asText(values[field.key], words) }))} /> : null
}
