"use client"

import * as React from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { useGuardedMutation } from '@open-mercato/ui/backend/injection/useGuardedMutation'
import { apiCallOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { buildOptimisticLockHeader, extractOptimisticLockConflict } from '@open-mercato/ui/backend/utils/optimisticLock'

export const INVOICES_KEY = 'invoicing'

type Send = { method: 'POST' | 'PUT'; url: string; body: Record<string, unknown>; updatedAt?: string; resourceKind?: string }

/** Saves a change to an invoice, reloads what shows invoices, and tells the user how it went. */
export function useInvoiceActions() {
  const t = useT()
  const queryClient = useQueryClient()
  const [busy, setBusy] = React.useState(false)
  const { runMutation, retryLastMutation } = useGuardedMutation({ contextId: 'invoicing' })

  const send = React.useCallback(async ({ method, url, body, updatedAt, resourceKind = 'sales.invoice' }: Send, savedMessage: string): Promise<{ id: string } | null> => {
    setBusy(true)
    try {
      const { result } = await runMutation({
        operation: () => apiCallOrThrow<{ id: string }>(url, {
          method,
          headers: { 'content-type': 'application/json', ...buildOptimisticLockHeader(updatedAt) },
          body: JSON.stringify(body),
        }, { errorMessage: t('invoicing.errors.failed', 'Something went wrong. Please try again.') }),
        context: { formId: 'invoicing', resourceKind, retryLastMutation },
        mutationPayload: body,
      })
      flash(savedMessage, 'success')
      return result
    } catch (error) {
      if (!extractOptimisticLockConflict(error)) {
        flash(error instanceof Error && error.message ? error.message : t('invoicing.errors.failed', 'Something went wrong. Please try again.'), 'error')
      }
      return null
    } finally {
      await queryClient.invalidateQueries({ queryKey: [INVOICES_KEY] })
      setBusy(false)
    }
  }, [queryClient, retryLastMutation, runMutation, t])

  return { busy, send }
}
