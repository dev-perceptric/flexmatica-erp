"use client"

import * as React from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { useGuardedMutation } from '@open-mercato/ui/backend/injection/useGuardedMutation'
import { apiCallOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { buildOptimisticLockHeader, extractOptimisticLockConflict } from '@open-mercato/ui/backend/utils/optimisticLock'

export type SaveRequest = {
  method: 'POST' | 'PUT' | 'DELETE'
  url: string
  body?: Record<string, unknown>
  /** Send it to refuse the change when someone else changed the record first. */
  updatedAt?: string | null
  resourceKind: string
}

/** Saves a change, loads what `queryKey` shows again, and tells the user how it went. */
export function useRecordActions(queryKey: string) {
  const t = useT()
  const queryClient = useQueryClient()
  const [busy, setBusy] = React.useState(false)
  const { runMutation, retryLastMutation } = useGuardedMutation({ contextId: queryKey })

  const send = React.useCallback(async ({ method, url, body = {}, updatedAt, resourceKind }: SaveRequest, savedMessage: string): Promise<{ id: string } | null> => {
    const failed = t('app.errors.failed', 'Something went wrong. Please try again.')
    setBusy(true)
    try {
      const { result } = await runMutation({
        operation: () => apiCallOrThrow<{ id: string }>(url, {
          method,
          headers: { 'content-type': 'application/json', ...buildOptimisticLockHeader(updatedAt ?? undefined) },
          body: JSON.stringify(body),
        }, { errorMessage: failed }),
        context: { formId: queryKey, resourceKind, retryLastMutation },
        mutationPayload: body,
      })
      flash(savedMessage, 'success')
      return result
    } catch (error) {
      if (!extractOptimisticLockConflict(error)) flash(error instanceof Error && error.message ? error.message : failed, 'error')
      return null
    } finally {
      await queryClient.invalidateQueries({ queryKey: [queryKey] })
      setBusy(false)
    }
  }, [queryClient, queryKey, retryLastMutation, runMutation, t])

  return { busy, send }
}
