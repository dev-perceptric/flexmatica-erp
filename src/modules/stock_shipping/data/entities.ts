import { Entity, Index, PrimaryKey, Property, Unique } from '@mikro-orm/decorators/legacy'

export type CheckedLine = {
  returnLineId: string
  /** How many went back on the shelf, in the unit they were sold in. The rest is written off. */
  restocked: string
}

/** Someone looked at the goods of a customer return and decided what goes back on the shelf. */
@Entity({ tableName: 'stock_return_checks' })
@Unique({ name: 'stock_return_checks_return_unique', properties: ['tenantId', 'organizationId', 'returnId'] })
@Index({ name: 'stock_return_checks_order_idx', properties: ['tenantId', 'organizationId', 'orderId'] })
export class StockReturnCheck {
  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ name: 'return_id', type: 'uuid' })
  returnId!: string

  @Property({ name: 'order_id', type: 'uuid' })
  orderId!: string

  @Property({ type: 'jsonb' })
  lines!: CheckedLine[]

  @Property({ name: 'checked_by', type: 'uuid', nullable: true })
  checkedBy?: string | null

  @Property({ name: 'created_at', type: Date, onCreate: () => new Date() })
  createdAt: Date = new Date()

  @Property({ name: 'updated_at', type: Date, onUpdate: () => new Date() })
  updatedAt: Date = new Date()
}
