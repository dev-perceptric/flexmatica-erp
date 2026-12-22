"use client"

import { useQuery } from '@tanstack/react-query'
import { useOrganizationScopeVersion } from '@open-mercato/shared/lib/frontend/useOrganizationScope'
import { apiCall } from '@open-mercato/ui/backend/utils/apiCall'
import type { InvoiceDocument } from '../types'
import { INVOICES_KEY } from './useInvoiceActions'

/** `data` is null when the invoice does not exist or belongs to a company the user has not chosen. */
export function useInvoice(id: string) {
  const scopeVersion = useOrganizationScopeVersion()
  return useQuery({
    queryKey: [INVOICES_KEY, 'one', id, scopeVersion],
    queryFn: async (): Promise<InvoiceDocument | null> => {
      const call = await apiCall<InvoiceDocument>(`/api/invoicing/invoices/${encodeURIComponent(id)}`)
      if (call.status === 404 || call.status === 400) return null
      if (!call.ok || !call.result) throw new Error(`Invoice did not load: ${call.status}`)
      return call.result
    },
  })
}
