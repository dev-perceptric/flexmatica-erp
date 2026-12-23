import type { TenantDataEncryptionService } from '@open-mercato/shared/lib/encryption/tenantDataEncryptionService'
import { E } from '@/.mercato/generated/entities.ids.generated'
import type { BillTo, Charge } from '../types'

export type Scope = { tenantId: string; organizationId: string }
export type Resolver = { resolve: <T = unknown>(name: string) => T }

/** What this module keeps with an invoice, in `metadata.invoicing`. */
export type InvoiceDetails = {
  orderId?: string
  orderNumber?: string
  /** Invoice line number to order line id. */
  orderLines?: Record<string, string>
  /** True when the invoice covers the whole order, which is allowed once at a time. */
  wholeOrder?: boolean
  charges?: Charge[]
  /** Encrypted, like the customer on the order. */
  billTo?: unknown
  /** Encrypted, like the comments on the order. */
  note?: unknown
  canceledAt?: string | null
  /** When the invoice was last emailed to the customer. */
  sentAt?: string
  /** On a credit note: the returns it covers. */
  returnIds?: string[]
  /** On a credit note: it takes off what the order dropped by, and never more. */
  followsOrder?: boolean
}

type Metadata = Record<string, unknown> | null | undefined

export function readDetails(metadata: Metadata): InvoiceDetails {
  const details = metadata?.invoicing
  return details && typeof details === 'object' ? (details as InvoiceDetails) : {}
}

export function withDetails(metadata: Metadata, changes: InvoiceDetails): Record<string, unknown> {
  return { ...metadata, invoicing: { ...readDetails(metadata), ...changes } }
}

const encryptionOf = (ctx: Resolver) => ctx.resolve<TenantDataEncryptionService>('tenantEncryptionService')

const parse = (value: unknown): unknown => {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

/**
 * Marks an encrypted value as ours. The history opens every encrypted value it finds in a saved record, so without the
 * mark an undo would compare an open address with a closed one and refuse, or save the open one.
 */
const SEALED = 'sealed:'
const mark = (value: unknown): unknown => (typeof value === 'string' && value ? `${SEALED}${value}` : value)
const unmark = (value: unknown): unknown => (typeof value === 'string' && value.startsWith(SEALED) ? value.slice(SEALED.length) : value ?? null)

/** Uses the order's own encryption rules, so an invoice never exposes more than the order it came from. */
export async function seal(ctx: Resolver, scope: Scope, open: { billTo?: BillTo; note?: string | null }): Promise<Pick<InvoiceDetails, 'billTo' | 'note'>> {
  const sealed = await encryptionOf(ctx).encryptEntityPayload(
    E.sales.sales_order,
    { customer_snapshot: open.billTo, comments: open.note },
    scope.tenantId,
    scope.organizationId,
  )
  return {
    ...(open.billTo !== undefined ? { billTo: mark(sealed.customer_snapshot) } : {}),
    ...(open.note !== undefined ? { note: mark(sealed.comments) } : {}),
  }
}

export async function unseal(ctx: Resolver, scope: Scope, details: InvoiceDetails): Promise<{ billTo: BillTo | null; note: string | null }> {
  const open = await encryptionOf(ctx).decryptEntityPayload(
    E.sales.sales_order,
    { customer_snapshot: unmark(details.billTo), comments: unmark(details.note) },
    scope.tenantId,
    scope.organizationId,
  )
  return {
    billTo: parse(open.customer_snapshot) as BillTo | null,
    note: typeof open.comments === 'string' ? open.comments : null,
  }
}
