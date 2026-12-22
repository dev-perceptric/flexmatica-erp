"use client"

import { useQuery } from '@tanstack/react-query'
import { useOrganizationScopeVersion } from '@open-mercato/shared/lib/frontend/useOrganizationScope'
import { apiCall } from '@open-mercato/ui/backend/utils/apiCall'

/** `data` is null when the record does not exist or belongs to a company the user has not chosen. */
export function useRecord<T>(queryKey: string, url: string | null) {
  const scopeVersion = useOrganizationScopeVersion()
  return useQuery({
    queryKey: [queryKey, 'one', url, scopeVersion],
    enabled: Boolean(url),
    queryFn: async (): Promise<T | null> => {
      const call = await apiCall<T>(url as string)
      if (call.status === 404 || call.status === 400) return null
      if (!call.ok || !call.result) throw new Error(`The record did not load: ${call.status}`)
      return call.result
    },
  })
}
