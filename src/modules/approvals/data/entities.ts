import { Entity, Index, PrimaryKey, Property } from '@mikro-orm/decorators/legacy'
import { ExactDecimalType } from '@open-mercato/shared/lib/db/exactDecimalType'
import type { ApprovalKind } from '../../../lib/approvalGate'
import type { RequestStatus } from '../types'

/** What needs approval in a company. There is one per company, and its id is the id of the company. */
@Entity({ tableName: 'approval_rules' })
export class ApprovalRules {
  @PrimaryKey({ type: 'uuid' })
  id!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ name: 'sales_limit', type: ExactDecimalType, columnType: 'numeric', nullable: true })
  salesLimit?: string | null

  @Property({ name: 'purchase_limit', type: ExactDecimalType, columnType: 'numeric', nullable: true })
  purchaseLimit?: string | null

  @Property({ name: 'allow_own', type: 'boolean', default: true })
  allowOwn: boolean = true

  @Property({ name: 'updated_at', type: Date, onUpdate: () => new Date() })
  updatedAt: Date = new Date()
}

@Entity({ tableName: 'approval_requests' })
@Index({ name: 'approval_requests_record_idx', properties: ['tenantId', 'organizationId', 'kind', 'recordId'] })
@Index({ name: 'approval_requests_status_idx', properties: ['tenantId', 'organizationId', 'status', 'requestedAt'] })
// Two people asking at the same moment make one request.
@Index({ name: 'approval_requests_one_waiting', expression: `create unique index "approval_requests_one_waiting" on "approval_requests" ("record_id") where "status" = 'waiting'` })
export class ApprovalRequest {
  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ type: 'text' })
  kind!: ApprovalKind

  /** The sales order or purchase order. */
  @Property({ name: 'record_id', type: 'uuid' })
  recordId!: string

  @Property({ type: 'text' })
  status!: RequestStatus

  @Property({ type: ExactDecimalType, columnType: 'numeric' })
  amount!: string

  @Property({ name: 'currency_code', type: 'text' })
  currencyCode!: string

  @Property({ type: 'text', nullable: true })
  note?: string | null

  /** What the approver wrote. */
  @Property({ type: 'text', nullable: true })
  reason?: string | null

  @Property({ name: 'requested_by', type: 'uuid', nullable: true })
  requestedBy?: string | null

  @Property({ name: 'requested_at', type: Date })
  requestedAt: Date = new Date()

  @Property({ name: 'decided_by', type: 'uuid', nullable: true })
  decidedBy?: string | null

  @Property({ name: 'decided_at', type: Date, nullable: true })
  decidedAt?: Date | null

  @Property({ name: 'updated_at', type: Date, onUpdate: () => new Date() })
  updatedAt: Date = new Date()
}
