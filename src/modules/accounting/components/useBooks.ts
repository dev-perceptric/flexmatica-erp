"use client"

import { useQuery } from '@tanstack/react-query'
import { hasFeature } from '@open-mercato/shared/security/features'
import { useOrganizationScopeVersion } from '@open-mercato/shared/lib/frontend/useOrganizationScope'
import { useBackendChrome } from '@open-mercato/ui/backend/BackendChromeProvider'
import { apiCall } from '@open-mercato/ui/backend/utils/apiCall'
import { useRecordActions } from '../../../components/records/useRecordActions'

export const ACCOUNTING_KEY = 'accounting'
export const useBooksActions = () => useRecordActions(ACCOUNTING_KEY)

/** Accounting is not on yet for this company. The pages show how to start instead of an error. */
export class NotStarted extends Error {}

/** Loads something from the books. `path` is what comes after `/api/accounting/`. */
export function useBooks<T>(path: string | null) {
  const scopeVersion = useOrganizationScopeVersion()
  return useQuery({
    queryKey: [ACCOUNTING_KEY, path, scopeVersion],
    enabled: path !== null,
    retry: false,
    queryFn: async (): Promise<T> => {
      const call = await apiCall<T & { error?: string; code?: string }>(`/api/accounting/${path}`)
      if (call.status === 422 && call.result?.code === 'not_started') throw new NotStarted()
      if (!call.ok || !call.result) throw new Error(call.result?.error ?? '')
      return call.result
    },
  })
}

type Right = 'view' | 'post' | 'manage'
/** Hides what this person may not do. The server checks it again. */
export function useMay(): (right: Right) => boolean {
  const { payload } = useBackendChrome()
  return (right) => hasFeature(payload?.grantedFeatures, `accounting.${right}`)
}
