import { Migration } from '@mikro-orm/migrations'
import { buildEncryptionMapBackfillSql } from '@open-mercato/shared/lib/encryption/migration-backfill'
import { defaultEncryptionMaps } from '../encryption'

export class Migration20261222164121_purchasing extends Migration {

  override name = 'Migration20261222164121';

  override up(): void | Promise<void> {
    this.addSql(`create table "purchasing_bills" ("id" uuid not null default gen_random_uuid(), "tenant_id" uuid not null, "organization_id" uuid not null, "number" text not null, "supplier_id" uuid not null, "supplier_name" text not null, "supplier_reference" text null, "order_id" uuid null, "currency_code" text not null, "exchange_rate" numeric not null default '1', "billed_on" date not null, "due_on" date not null, "subtotal" numeric not null default '0', "tax" numeric not null default '0', "total" numeric not null default '0', "paid" numeric not null default '0', "note" text null, "created_by" uuid null, "canceled_at" timestamptz null, "created_at" timestamptz not null, "updated_at" timestamptz not null, "deleted_at" timestamptz null, primary key ("id"));`);
    this.addSql(`create index "purchasing_bills_due_idx" on "purchasing_bills" ("tenant_id", "organization_id", "due_on");`);
    this.addSql(`create index "purchasing_bills_order_idx" on "purchasing_bills" ("order_id");`);
    this.addSql(`create index "purchasing_bills_supplier_idx" on "purchasing_bills" ("tenant_id", "organization_id", "supplier_id");`);
    this.addSql(`alter table "purchasing_bills" add constraint "purchasing_bills_number_unique" unique ("tenant_id", "organization_id", "number");`);

    this.addSql(`create table "purchasing_bill_lines" ("id" uuid not null default gen_random_uuid(), "tenant_id" uuid not null, "organization_id" uuid not null, "bill_id" uuid not null, "order_line_id" uuid null, "kind" text not null default 'item', "position" int not null, "name" text not null, "quantity" numeric not null, "unit_cost" numeric not null, "tax_rate" numeric not null default '0', primary key ("id"));`);
    this.addSql(`create index "purchasing_bill_lines_order_line_idx" on "purchasing_bill_lines" ("order_line_id");`);
    this.addSql(`create index "purchasing_bill_lines_bill_idx" on "purchasing_bill_lines" ("bill_id");`);

    this.addSql(`create table "purchasing_cost_entries" ("id" uuid not null default gen_random_uuid(), "tenant_id" uuid not null, "organization_id" uuid not null, "variant_id" uuid not null, "kind" text not null, "receipt_id" uuid null, "quantity" numeric not null default '0', "unit_cost" numeric not null, "stock_before" numeric not null default '0', "average_after" numeric not null, "voided_at" timestamptz null, "created_by" uuid null, "created_at" timestamptz not null, primary key ("id"));`);
    this.addSql(`create index "purchasing_cost_entries_receipt_idx" on "purchasing_cost_entries" ("receipt_id");`);
    this.addSql(`create index "purchasing_cost_entries_variant_idx" on "purchasing_cost_entries" ("tenant_id", "organization_id", "variant_id", "created_at");`);

    this.addSql(`create table "purchasing_counters" ("id" uuid not null default gen_random_uuid(), "tenant_id" uuid not null, "organization_id" uuid not null, "kind" text not null, "value" int not null, primary key ("id"));`);
    this.addSql(`alter table "purchasing_counters" add constraint "purchasing_counters_kind_unique" unique ("tenant_id", "organization_id", "kind");`);

    this.addSql(`create table "purchasing_orders" ("id" uuid not null default gen_random_uuid(), "tenant_id" uuid not null, "organization_id" uuid not null, "number" text not null, "supplier_id" uuid not null, "supplier_name" text not null, "status" text not null default 'draft', "currency_code" text not null, "exchange_rate" numeric not null default '1', "expected_on" date null, "subtotal" numeric not null default '0', "shipping" numeric not null default '0', "tax" numeric not null default '0', "total" numeric not null default '0', "note" text null, "ordered_at" timestamptz null, "created_by" uuid null, "created_at" timestamptz not null, "updated_at" timestamptz not null, "deleted_at" timestamptz null, primary key ("id"));`);
    this.addSql(`create index "purchasing_orders_supplier_idx" on "purchasing_orders" ("tenant_id", "organization_id", "supplier_id");`);
    this.addSql(`alter table "purchasing_orders" add constraint "purchasing_orders_number_unique" unique ("tenant_id", "organization_id", "number");`);

    this.addSql(`create table "purchasing_order_lines" ("id" uuid not null default gen_random_uuid(), "tenant_id" uuid not null, "organization_id" uuid not null, "order_id" uuid not null, "position" int not null, "variant_id" uuid null, "name" text not null, "sku" text null, "quantity" numeric not null, "unit_cost" numeric not null, "tax_rate" numeric not null default '0', primary key ("id"));`);
    this.addSql(`create index "purchasing_order_lines_variant_idx" on "purchasing_order_lines" ("tenant_id", "organization_id", "variant_id");`);
    this.addSql(`create index "purchasing_order_lines_order_idx" on "purchasing_order_lines" ("order_id");`);

    this.addSql(`create table "purchasing_payments" ("id" uuid not null default gen_random_uuid(), "tenant_id" uuid not null, "organization_id" uuid not null, "bill_id" uuid not null, "amount" numeric not null, "paid_on" date not null, "reference" text null, "created_by" uuid null, "created_at" timestamptz not null, "updated_at" timestamptz not null, "deleted_at" timestamptz null, primary key ("id"));`);
    this.addSql(`create index "purchasing_payments_bill_idx" on "purchasing_payments" ("bill_id");`);

    this.addSql(`create table "purchasing_receipts" ("id" uuid not null default gen_random_uuid(), "tenant_id" uuid not null, "organization_id" uuid not null, "order_id" uuid not null, "number" text not null, "warehouse_id" uuid not null, "location_id" uuid not null, "note" text null, "created_by" uuid null, "canceled_at" timestamptz null, "created_at" timestamptz not null, "updated_at" timestamptz not null, primary key ("id"));`);
    this.addSql(`create index "purchasing_receipts_order_idx" on "purchasing_receipts" ("order_id");`);
    this.addSql(`alter table "purchasing_receipts" add constraint "purchasing_receipts_number_unique" unique ("tenant_id", "organization_id", "number");`);

    this.addSql(`create table "purchasing_receipt_lines" ("id" uuid not null default gen_random_uuid(), "tenant_id" uuid not null, "organization_id" uuid not null, "receipt_id" uuid not null, "order_line_id" uuid not null, "variant_id" uuid not null, "quantity" numeric not null, "unit_cost" numeric not null, "lot_number" text null, "expires_on" date null, "serial_numbers" jsonb null, primary key ("id"));`);
    this.addSql(`create index "purchasing_receipt_lines_order_line_idx" on "purchasing_receipt_lines" ("order_line_id");`);
    this.addSql(`create index "purchasing_receipt_lines_receipt_idx" on "purchasing_receipt_lines" ("receipt_id");`);

    this.addSql(`create table "purchasing_suppliers" ("id" uuid not null default gen_random_uuid(), "tenant_id" uuid not null, "organization_id" uuid not null, "name" text not null, "contact_name" text null, "email" text null, "phone" text null, "address" text null, "tax_id" text null, "payment_details" text null, "notes" text null, "currency_code" text null, "payment_terms_days" int not null default 30, "is_active" boolean not null default true, "created_at" timestamptz not null, "updated_at" timestamptz not null, "deleted_at" timestamptz null, primary key ("id"));`);
    this.addSql(`create index "purchasing_suppliers_scope_idx" on "purchasing_suppliers" ("tenant_id", "organization_id", "name");`);

    // Tenants made after this get these from encryption.ts. This is for the ones that are there already.
    for (const map of defaultEncryptionMaps) this.addSql(buildEncryptionMapBackfillSql(map));
  }

  override down(): void {
    for (const table of ['suppliers', 'receipt_lines', 'receipts', 'payments', 'order_lines', 'orders', 'counters', 'cost_entries', 'bill_lines', 'bills']) {
      this.addSql(`drop table if exists "purchasing_${table}" cascade;`);
    }
  }

}
