import type { ApprovalKind } from '../../lib/approvalGate'
import type { Page } from '../../lib/lists'

export const REQUEST_STATUSES = ['waiting', 'approved', 'declined', 'withdrawn'] as const
export type RequestStatus = (typeof REQUEST_STATUSES)[number]

/** Amounts are in the company's own currency, tax included. Null means that no order needs approval. */
export type Rules = {
  id: string
  salesLimit: string | null
  purchaseLimit: string | null
  /** Whether people who may approve can also approve what they asked for themselves. */
  allowOwn: boolean
  updatedAt: string | null
}
export type RulesView = Rules & { currency: string | null }

export type RequestData = {
  id: string
  kind: ApprovalKind
  recordId: string
  status: RequestStatus
  /** The order total this is about. */
  amount: string
  currencyCode: string
  note: string | null
  reason: string | null
  requestedBy: string | null
  requestedAt: string
  decidedBy: string | null
  decidedAt: string | null
  updatedAt: string | null
}

/** What an order page needs to know. `state` is null when there is nothing to say. */
export type ApprovalView = {
  state: 'needed' | 'raised' | 'waiting' | 'declined' | 'approved' | null
  limit: string | null
  limitCurrency: string | null
  total: string
  currencyCode: string
  approvedUpTo: string | null
  request: (Omit<RequestData, 'requestedBy' | 'decidedBy'> & { requestedBy: string | null; decidedBy: string | null }) | null
  canAsk: boolean
  canDecide: boolean
  canWithdraw: boolean
}

export type RequestSummary = {
  id: string
  kind: ApprovalKind
  recordId: string
  number: string
  party: string | null
  total: string
  currencyCode: string
  status: RequestStatus
  requestedBy: string | null
  requestedAt: string
  decidedBy: string | null
  decidedAt: string | null
  updatedAt: string | null
  canDecide: boolean
}
export type RequestList = Page<RequestSummary>
