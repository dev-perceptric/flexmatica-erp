"use client"

import * as React from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { subscribeSalesDocumentTotalsRefresh } from '@open-mercato/core/modules/sales/lib/frontend/documentTotalsEvents'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { useGuardedMutation } from '@open-mercato/ui/backend/injection/useGuardedMutation'
import { apiCallOrThrow, readApiResultOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import type { ReturnedGoods } from '../lib/returns'

const KEY = 'stock_shipping.returned-goods'

/** The returns of an order that hold goods counted in stock. */
export function useReturnedGoods(orderId: string | undefined) {
  const queryClient = useQueryClient()
  React.useEffect(() => subscribeSalesDocumentTotalsRefresh((detail) => {
    if (detail.documentId === orderId) void queryClient.invalidateQueries({ queryKey: [KEY, orderId] })
  }), [orderId, queryClient])
  return useQuery({
    queryKey: [KEY, orderId],
    queryFn: async () => (await readApiResultOrThrow<{ items: ReturnedGoods[] }>(`/api/stock_shipping/returns?orderId=${orderId}`)).items,
    enabled: Boolean(orderId),
    refetchOnMount: 'always',
  })
}

export function useReturnActions(orderId: string) {
  const t = useT()
  const queryClient = useQueryClient()
  const [busy, setBusy] = React.useState(false)
  const { runMutation, retryLastMutation } = useGuardedMutation({ contextId: 'stock_shipping.returns' })

  const send = React.useCallback(async (method: 'POST' | 'DELETE', body: Record<string, unknown>, savedMessage: string): Promise<boolean> => {
    const failed = t('app.errors.failed', 'Something went wrong. Please try again.')
    setBusy(true)
    try {
      await runMutation({
        operation: () => apiCallOrThrow('/api/stock_shipping/returns', { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }, { errorMessage: failed }),
        context: { formId: 'stock_shipping.returns', resourceKind: 'sales.return', retryLastMutation },
        mutationPayload: body,
      })
      flash(savedMessage, 'success')
      return true
    } catch (error) {
      flash(error instanceof Error && error.message ? error.message : failed, 'error')
      return false
    } finally {
      await queryClient.invalidateQueries({ queryKey: [KEY, orderId] })
      setBusy(false)
    }
  }, [orderId, queryClient, retryLastMutation, runMutation, t])

  return { busy, send }
}
