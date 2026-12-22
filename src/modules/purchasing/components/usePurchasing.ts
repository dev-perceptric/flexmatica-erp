"use client"

import { useQuery } from '@tanstack/react-query'
import { hasFeature } from '@open-mercato/shared/security/features'
import { useOrganizationScopeVersion } from '@open-mercato/shared/lib/frontend/useOrganizationScope'
import { useBackendChrome } from '@open-mercato/ui/backend/BackendChromeProvider'
import { readApiResultOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { useRecord } from '../../../components/records/useRecord'
import { useRecordActions } from '../../../components/records/useRecordActions'
import type { CurrencyChoices } from '../lib/products'

export const PURCHASING_KEY = 'purchasing'

export const usePurchasingActions = () => useRecordActions(PURCHASING_KEY)
export const usePurchasingRecord = <T,>(path: string | null) => useRecord<T>(PURCHASING_KEY, path && `/api/purchasing/${path}`)

export function useCurrencies() {
  const scopeVersion = useOrganizationScopeVersion()
  return useQuery({ queryKey: [PURCHASING_KEY, 'currencies', scopeVersion], queryFn: () => readApiResultOrThrow<CurrencyChoices>('/api/purchasing/currencies') })
}

type Right = 'suppliers.view' | 'suppliers.manage' | 'orders.manage' | 'receipts.manage' | 'bills.view' | 'bills.manage' | 'costs.view' | 'costs.manage'

/** Hides what this person may not do. The server checks it again. */
export function useMay(): (right: Right) => boolean {
  const { payload } = useBackendChrome()
  return (right) => hasFeature(payload?.grantedFeatures, `purchasing.${right}`)
}
