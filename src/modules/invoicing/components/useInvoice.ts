"use client"

import { useQuery } from '@tanstack/react-query'
import { useOrganizationScopeVersion } from '@open-mercato/shared/lib/frontend/useOrganizationScope'
import { apiCall } from '@open-mercato/ui/backend/utils/apiCall'
import type { CreditNoteDocument, InvoiceDocument } from '../types'
import { INVOICES_KEY } from './useInvoiceActions'

/** `data` is null when the record does not exist or belongs to a company the user has not chosen. */
function useDocument<T>(path: 'invoices' | 'credit-notes', id: string) {
  const scopeVersion = useOrganizationScopeVersion()
  return useQuery({
    queryKey: [INVOICES_KEY, path, 'one', id, scopeVersion],
    queryFn: async (): Promise<T | null> => {
      const call = await apiCall<T>(`/api/invoicing/${path}/${encodeURIComponent(id)}`)
      if (call.status === 404 || call.status === 400) return null
      if (!call.ok || !call.result) throw new Error(`The document did not load: ${call.status}`)
      return call.result
    },
  })
}

export const useInvoice = (id: string) => useDocument<InvoiceDocument>('invoices', id)
export const useCreditNote = (id: string) => useDocument<CreditNoteDocument>('credit-notes', id)
