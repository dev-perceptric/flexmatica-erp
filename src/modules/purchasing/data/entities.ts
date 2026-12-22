import { Entity, Index, PrimaryKey, Property, Unique } from '@mikro-orm/decorators/legacy'
import { ExactDecimalType } from '@open-mercato/shared/lib/db/exactDecimalType'

// Records point at each other, and at products and warehouses, by id only. Names are copied at the time of saving,
// so an old order still reads the same after a supplier or product is renamed.

@Entity({ tableName: 'purchasing_suppliers' })
@Index({ name: 'purchasing_suppliers_scope_idx', properties: ['tenantId', 'organizationId', 'name'] })
export class PurchasingSupplier {
  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ type: 'text' })
  name!: string

  @Property({ name: 'contact_name', type: 'text', nullable: true })
  contactName?: string | null

  @Property({ type: 'text', nullable: true })
  email?: string | null

  @Property({ type: 'text', nullable: true })
  phone?: string | null

  @Property({ type: 'text', nullable: true })
  address?: string | null

  @Property({ name: 'tax_id', type: 'text', nullable: true })
  taxId?: string | null

  @Property({ name: 'payment_details', type: 'text', nullable: true })
  paymentDetails?: string | null

  @Property({ type: 'text', nullable: true })
  notes?: string | null

  @Property({ name: 'currency_code', type: 'text', nullable: true })
  currencyCode?: string | null

  @Property({ name: 'payment_terms_days', type: 'integer', default: 30 })
  paymentTermsDays: number = 30

  @Property({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean = true

  @Property({ name: 'created_at', type: Date, onCreate: () => new Date() })
  createdAt: Date = new Date()

  @Property({ name: 'updated_at', type: Date, onUpdate: () => new Date() })
  updatedAt: Date = new Date()

  @Property({ name: 'deleted_at', type: Date, nullable: true })
  deletedAt?: Date | null
}

export type OrderStatus = 'draft' | 'ordered' | 'closed' | 'canceled'

@Entity({ tableName: 'purchasing_orders' })
@Unique({ name: 'purchasing_orders_number_unique', properties: ['tenantId', 'organizationId', 'number'] })
@Index({ name: 'purchasing_orders_supplier_idx', properties: ['tenantId', 'organizationId', 'supplierId'] })
export class PurchasingOrder {
  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ type: 'text' })
  number!: string

  @Property({ name: 'supplier_id', type: 'uuid' })
  supplierId!: string

  @Property({ name: 'supplier_name', type: 'text' })
  supplierName!: string

  @Property({ type: 'text', default: 'draft' })
  status: OrderStatus = 'draft'

  @Property({ name: 'currency_code', type: 'text' })
  currencyCode!: string

  /** How much one unit of the order currency was worth in the company's own currency. */
  @Property({ name: 'exchange_rate', type: ExactDecimalType, columnType: 'numeric', default: '1' })
  exchangeRate: string = '1'

  @Property({ name: 'expected_on', type: 'date', nullable: true })
  expectedOn?: string | null

  @Property({ type: ExactDecimalType, columnType: 'numeric', default: '0' })
  subtotal: string = '0'

  @Property({ type: ExactDecimalType, columnType: 'numeric', default: '0' })
  shipping: string = '0'

  @Property({ type: ExactDecimalType, columnType: 'numeric', default: '0' })
  tax: string = '0'

  @Property({ type: ExactDecimalType, columnType: 'numeric', default: '0' })
  total: string = '0'

  @Property({ type: 'text', nullable: true })
  note?: string | null

  @Property({ name: 'ordered_at', type: Date, nullable: true })
  orderedAt?: Date | null

  @Property({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy?: string | null

  @Property({ name: 'created_at', type: Date, onCreate: () => new Date() })
  createdAt: Date = new Date()

  @Property({ name: 'updated_at', type: Date, onUpdate: () => new Date() })
  updatedAt: Date = new Date()

  @Property({ name: 'deleted_at', type: Date, nullable: true })
  deletedAt?: Date | null
}

@Entity({ tableName: 'purchasing_order_lines' })
@Index({ name: 'purchasing_order_lines_order_idx', properties: ['orderId'] })
@Index({ name: 'purchasing_order_lines_variant_idx', properties: ['tenantId', 'organizationId', 'variantId'] })
export class PurchasingOrderLine {
  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ name: 'order_id', type: 'uuid' })
  orderId!: string

  @Property({ type: 'integer' })
  position!: number

  /** Empty for things that are not a product, such as a setup fee. Those are never received into stock. */
  @Property({ name: 'variant_id', type: 'uuid', nullable: true })
  variantId?: string | null

  @Property({ type: 'text' })
  name!: string

  @Property({ type: 'text', nullable: true })
  sku?: string | null

  @Property({ type: ExactDecimalType, columnType: 'numeric' })
  quantity!: string

  @Property({ name: 'unit_cost', type: ExactDecimalType, columnType: 'numeric' })
  unitCost!: string

  @Property({ name: 'tax_rate', type: ExactDecimalType, columnType: 'numeric', default: '0' })
  taxRate: string = '0'
}

@Entity({ tableName: 'purchasing_receipts' })
@Unique({ name: 'purchasing_receipts_number_unique', properties: ['tenantId', 'organizationId', 'number'] })
@Index({ name: 'purchasing_receipts_order_idx', properties: ['orderId'] })
export class PurchasingReceipt {
  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ name: 'order_id', type: 'uuid' })
  orderId!: string

  @Property({ type: 'text' })
  number!: string

  @Property({ name: 'warehouse_id', type: 'uuid' })
  warehouseId!: string

  @Property({ name: 'location_id', type: 'uuid' })
  locationId!: string

  @Property({ type: 'text', nullable: true })
  note?: string | null

  @Property({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy?: string | null

  @Property({ name: 'canceled_at', type: Date, nullable: true })
  canceledAt?: Date | null

  @Property({ name: 'created_at', type: Date, onCreate: () => new Date() })
  createdAt: Date = new Date()

  @Property({ name: 'updated_at', type: Date, onUpdate: () => new Date() })
  updatedAt: Date = new Date()
}

@Entity({ tableName: 'purchasing_receipt_lines' })
@Index({ name: 'purchasing_receipt_lines_receipt_idx', properties: ['receiptId'] })
@Index({ name: 'purchasing_receipt_lines_order_line_idx', properties: ['orderLineId'] })
export class PurchasingReceiptLine {
  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ name: 'receipt_id', type: 'uuid' })
  receiptId!: string

  @Property({ name: 'order_line_id', type: 'uuid' })
  orderLineId!: string

  @Property({ name: 'variant_id', type: 'uuid' })
  variantId!: string

  @Property({ type: ExactDecimalType, columnType: 'numeric' })
  quantity!: string

  /** With its share of the shipping, in the company's own currency. */
  @Property({ name: 'unit_cost', type: ExactDecimalType, columnType: 'numeric' })
  unitCost!: string

  /** Only for products that are tracked by lot or serial number. */
  @Property({ name: 'lot_number', type: 'text', nullable: true })
  lotNumber?: string | null

  @Property({ name: 'expires_on', type: 'date', nullable: true })
  expiresOn?: string | null

  @Property({ name: 'serial_numbers', type: 'json', nullable: true })
  serialNumbers?: string[] | null
}

@Entity({ tableName: 'purchasing_bills' })
@Unique({ name: 'purchasing_bills_number_unique', properties: ['tenantId', 'organizationId', 'number'] })
@Index({ name: 'purchasing_bills_supplier_idx', properties: ['tenantId', 'organizationId', 'supplierId'] })
@Index({ name: 'purchasing_bills_order_idx', properties: ['orderId'] })
@Index({ name: 'purchasing_bills_due_idx', properties: ['tenantId', 'organizationId', 'dueOn'] })
export class PurchasingBill {
  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ type: 'text' })
  number!: string

  @Property({ name: 'supplier_id', type: 'uuid' })
  supplierId!: string

  @Property({ name: 'supplier_name', type: 'text' })
  supplierName!: string

  /** The number printed on the supplier's own bill. */
  @Property({ name: 'supplier_reference', type: 'text', nullable: true })
  supplierReference?: string | null

  @Property({ name: 'order_id', type: 'uuid', nullable: true })
  orderId?: string | null

  @Property({ name: 'currency_code', type: 'text' })
  currencyCode!: string

  @Property({ name: 'exchange_rate', type: ExactDecimalType, columnType: 'numeric', default: '1' })
  exchangeRate: string = '1'

  @Property({ name: 'billed_on', type: 'date' })
  billedOn!: string

  @Property({ name: 'due_on', type: 'date' })
  dueOn!: string

  @Property({ type: ExactDecimalType, columnType: 'numeric', default: '0' })
  subtotal: string = '0'

  @Property({ type: ExactDecimalType, columnType: 'numeric', default: '0' })
  tax: string = '0'

  @Property({ type: ExactDecimalType, columnType: 'numeric', default: '0' })
  total: string = '0'

  @Property({ type: ExactDecimalType, columnType: 'numeric', default: '0' })
  paid: string = '0'

  @Property({ type: 'text', nullable: true })
  note?: string | null

  @Property({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy?: string | null

  @Property({ name: 'canceled_at', type: Date, nullable: true })
  canceledAt?: Date | null

  @Property({ name: 'created_at', type: Date, onCreate: () => new Date() })
  createdAt: Date = new Date()

  @Property({ name: 'updated_at', type: Date, onUpdate: () => new Date() })
  updatedAt: Date = new Date()

  @Property({ name: 'deleted_at', type: Date, nullable: true })
  deletedAt?: Date | null
}

export type BillLineKind = 'item' | 'shipping'

@Entity({ tableName: 'purchasing_bill_lines' })
@Index({ name: 'purchasing_bill_lines_bill_idx', properties: ['billId'] })
@Index({ name: 'purchasing_bill_lines_order_line_idx', properties: ['orderLineId'] })
export class PurchasingBillLine {
  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ name: 'bill_id', type: 'uuid' })
  billId!: string

  @Property({ name: 'order_line_id', type: 'uuid', nullable: true })
  orderLineId?: string | null

  /** `shipping` marks the line that bills the shipping of the purchase order. */
  @Property({ type: 'text', default: 'item' })
  kind: BillLineKind = 'item'

  @Property({ type: 'integer' })
  position!: number

  @Property({ type: 'text' })
  name!: string

  @Property({ type: ExactDecimalType, columnType: 'numeric' })
  quantity!: string

  @Property({ name: 'unit_cost', type: ExactDecimalType, columnType: 'numeric' })
  unitCost!: string

  @Property({ name: 'tax_rate', type: ExactDecimalType, columnType: 'numeric', default: '0' })
  taxRate: string = '0'
}

@Entity({ tableName: 'purchasing_payments' })
@Index({ name: 'purchasing_payments_bill_idx', properties: ['billId'] })
export class PurchasingPayment {
  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ name: 'bill_id', type: 'uuid' })
  billId!: string

  @Property({ type: ExactDecimalType, columnType: 'numeric' })
  amount!: string

  @Property({ name: 'paid_on', type: 'date' })
  paidOn!: string

  @Property({ type: 'text', nullable: true })
  reference?: string | null

  @Property({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy?: string | null

  @Property({ name: 'created_at', type: Date, onCreate: () => new Date() })
  createdAt: Date = new Date()

  @Property({ name: 'updated_at', type: Date, onUpdate: () => new Date() })
  updatedAt: Date = new Date()

  @Property({ name: 'deleted_at', type: Date, nullable: true })
  deletedAt?: Date | null
}

export type CostKind = 'receipt' | 'set'

/** One step in the average cost of a product, in the company's own currency. The newest step is today's cost. */
@Entity({ tableName: 'purchasing_cost_entries' })
@Index({ name: 'purchasing_cost_entries_variant_idx', properties: ['tenantId', 'organizationId', 'variantId', 'createdAt'] })
@Index({ name: 'purchasing_cost_entries_receipt_idx', properties: ['receiptId'] })
export class PurchasingCostEntry {
  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ name: 'variant_id', type: 'uuid' })
  variantId!: string

  @Property({ type: 'text' })
  kind!: CostKind

  @Property({ name: 'receipt_id', type: 'uuid', nullable: true })
  receiptId?: string | null

  @Property({ type: ExactDecimalType, columnType: 'numeric', default: '0' })
  quantity: string = '0'

  @Property({ name: 'unit_cost', type: ExactDecimalType, columnType: 'numeric' })
  unitCost!: string

  @Property({ name: 'stock_before', type: ExactDecimalType, columnType: 'numeric', default: '0' })
  stockBefore: string = '0'

  @Property({ name: 'average_after', type: ExactDecimalType, columnType: 'numeric' })
  averageAfter!: string

  /** Set when the receipt behind it was canceled. */
  @Property({ name: 'voided_at', type: Date, nullable: true })
  voidedAt?: Date | null

  @Property({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy?: string | null

  @Property({ name: 'created_at', type: Date, onCreate: () => new Date() })
  createdAt: Date = new Date()
}

/** The last number given out for purchase orders, receipts and bills of a company. */
@Entity({ tableName: 'purchasing_counters' })
@Unique({ name: 'purchasing_counters_kind_unique', properties: ['tenantId', 'organizationId', 'kind'] })
export class PurchasingCounter {
  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ type: 'text' })
  kind!: string

  @Property({ type: 'integer' })
  value!: number
}
