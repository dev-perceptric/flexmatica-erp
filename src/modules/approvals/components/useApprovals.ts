"use client"

import type { ApprovalKind } from '../../../lib/approvalGate'
import { useRecord } from '../../../components/records/useRecord'
import { useRecordActions } from '../../../components/records/useRecordActions'
import type { ApprovalView } from '../types'

export const APPROVALS_KEY = 'approvals'

export const useApprovalActions = () => useRecordActions(APPROVALS_KEY)

/** `version` is anything that changes when the order changes, so the notice is never about an old total. */
export const useApproval = (kind: ApprovalKind, recordId: string, version: string) =>
  useRecord<ApprovalView>(APPROVALS_KEY, `/api/approvals/status?${new URLSearchParams({ kind, recordId, v: version })}`)
