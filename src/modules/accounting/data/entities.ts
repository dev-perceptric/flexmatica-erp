import { Entity, Index, PrimaryKey, Property, Unique } from '@mikro-orm/decorators/legacy'
import { ExactDecimalType } from '@open-mercato/shared/lib/db/exactDecimalType'
import type { Basis, BankLineStatus, PostingKind, PostingStatus, Role } from '../types'

/** One row per company that turned accounting on. Without it nothing is posted. */
@Entity({ tableName: 'accounting_settings' })
@Unique({ name: 'accounting_settings_company_unique', properties: ['tenantId', 'organizationId'] })
export class AccountingSettings {
  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  /** Documents dated before this day are not posted. The opening balances cover them. */
  @Property({ name: 'start_day', type: 'date' })
  startDay!: string

  /** 1 is January. */
  @Property({ name: 'year_start_month', type: 'integer', default: 1 })
  yearStartMonth: number = 1

  /** Which ledger account each part of an automatic entry goes to. */
  @Property({ type: 'json' })
  accounts!: Record<Role, string>

  /** Payment methods whose money lands on another account than the usual one. */
  @Property({ name: 'method_accounts', type: 'json' })
  methodAccounts: Record<string, string> = {}

  @Property({ name: 'refreshed_at', type: Date, nullable: true })
  refreshedAt?: Date | null

  /** Documents the background still has to add. */
  @Property({ type: 'integer', default: 0 })
  waiting: number = 0

  @Property({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy?: string | null

  @Property({ name: 'created_at', type: Date, onCreate: () => new Date() })
  createdAt: Date = new Date()

  @Property({ name: 'updated_at', type: Date })
  updatedAt: Date = new Date()
}

/** What is in the books for one document. */
@Entity({ tableName: 'accounting_postings' })
@Unique({ name: 'accounting_postings_source_unique', properties: ['tenantId', 'organizationId', 'kind', 'sourceId'] })
@Index({ name: 'accounting_postings_status_idx', properties: ['tenantId', 'organizationId', 'status'] })
@Index({ name: 'accounting_postings_group_idx', properties: ['groupId'] })
@Index({ name: 'accounting_postings_entry_idx', properties: ['entryId'] })
export class AccountingPosting {
  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ type: 'text' })
  kind!: PostingKind

  @Property({ name: 'source_id', type: 'uuid' })
  sourceId!: string

  /** The version of the document this row was worked out from. */
  @Property({ type: 'text' })
  version!: string

  @Property({ type: 'text' })
  status!: PostingStatus

  /** The day of the document. The entry can be on a later day when this one was locked. */
  @Property({ type: 'date', nullable: true })
  day?: string | null

  @Property({ type: 'text', nullable: true })
  number?: string | null

  /** The order, purchase order or bill this document belongs to. */
  @Property({ name: 'group_id', type: 'uuid', nullable: true })
  groupId?: string | null

  @Property({ name: 'currency_code', type: 'text', nullable: true })
  currencyCode?: string | null

  @Property({ type: 'json' })
  basis: Basis = {}

  @Property({ type: 'json', nullable: true })
  problem?: { code: string; values?: Record<string, string> } | null

  /** The journal entry that counts now. Empty when there is nothing in the books. */
  @Property({ name: 'entry_id', type: 'uuid', nullable: true })
  entryId?: string | null

  @Property({ name: 'checked_at', type: Date })
  checkedAt: Date = new Date()

  @Property({ name: 'created_at', type: Date, onCreate: () => new Date() })
  createdAt: Date = new Date()

  /** Changes only when the row itself does, because entries about a whole order depend on it. */
  @Property({ name: 'updated_at', type: Date })
  updatedAt: Date = new Date()
}

/** The expense account someone chose for a line of a supplier bill. */
@Entity({ tableName: 'accounting_bill_line_accounts' })
@Unique({ name: 'accounting_bill_line_accounts_line_unique', properties: ['tenantId', 'organizationId', 'billLineId'] })
export class AccountingBillLineAccount {
  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ name: 'bill_line_id', type: 'uuid' })
  billLineId!: string

  /** The next bill of this supplier starts with the same account. */
  @Property({ name: 'supplier_id', type: 'uuid' })
  supplierId!: string

  @Property({ name: 'account_id', type: 'uuid' })
  accountId!: string

  @Property({ name: 'created_at', type: Date, onCreate: () => new Date() })
  createdAt: Date = new Date()

  @Property({ name: 'updated_at', type: Date, onUpdate: () => new Date() })
  updatedAt: Date = new Date()
}

@Entity({ tableName: 'accounting_bank_lines' })
@Unique({ name: 'accounting_bank_lines_fingerprint_unique', properties: ['tenantId', 'organizationId', 'accountId', 'fingerprint'] })
@Index({ name: 'accounting_bank_lines_list_idx', properties: ['tenantId', 'organizationId', 'accountId', 'status', 'day'] })
export class AccountingBankLine {
  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ name: 'account_id', type: 'uuid' })
  accountId!: string

  @Property({ type: 'date' })
  day!: string

  /** Money in is positive, money out is negative. In the currency of the bank account. */
  @Property({ type: ExactDecimalType, columnType: 'numeric' })
  amount!: string

  @Property({ type: 'text' })
  description!: string

  /** The same line in a second file has the same fingerprint, so it is added once. */
  @Property({ type: 'text' })
  fingerprint!: string

  @Property({ type: 'text', default: 'open' })
  status: BankLineStatus = 'open'

  /** The entry someone recorded from this line. Taking the line back reverses it. */
  @Property({ name: 'entry_id', type: 'uuid', nullable: true })
  entryId?: string | null

  @Property({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy?: string | null

  @Property({ name: 'created_at', type: Date, onCreate: () => new Date() })
  createdAt: Date = new Date()

  @Property({ name: 'updated_at', type: Date, onUpdate: () => new Date() })
  updatedAt: Date = new Date()
}

/** Ties a bank line to the journal lines it paid for. A journal line can be on the bank statement once. */
@Entity({ tableName: 'accounting_bank_matches' })
@Unique({ name: 'accounting_bank_matches_entry_line_unique', properties: ['entryLineId'] })
@Index({ name: 'accounting_bank_matches_bank_line_idx', properties: ['bankLineId'] })
export class AccountingBankMatch {
  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ name: 'bank_line_id', type: 'uuid' })
  bankLineId!: string

  @Property({ name: 'entry_line_id', type: 'uuid' })
  entryLineId!: string

  @Property({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy?: string | null

  @Property({ name: 'created_at', type: Date, onCreate: () => new Date() })
  createdAt: Date = new Date()
}
