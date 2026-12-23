import { Migration } from '@mikro-orm/migrations'
import { defaultEncryptionMaps as ledgerMaps } from '@open-mercato/core/modules/ledger/encryption'
import { buildEncryptionMapBackfillSql } from '@open-mercato/shared/lib/encryption/migration-backfill'
import { defaultEncryptionMaps } from '../encryption'

export class Migration20261223072548_accounting extends Migration {

  override name = 'Migration20261223072548';

  override up(): void | Promise<void> {
    this.addSql(`create table "accounting_bank_lines" ("id" uuid not null default gen_random_uuid(), "tenant_id" uuid not null, "organization_id" uuid not null, "account_id" uuid not null, "day" date not null, "amount" numeric not null, "description" text not null, "fingerprint" text not null, "status" text not null default 'open', "entry_id" uuid null, "created_by" uuid null, "created_at" timestamptz not null, "updated_at" timestamptz not null, primary key ("id"));`);
    this.addSql(`create index "accounting_bank_lines_list_idx" on "accounting_bank_lines" ("tenant_id", "organization_id", "account_id", "status", "day");`);
    this.addSql(`alter table "accounting_bank_lines" add constraint "accounting_bank_lines_fingerprint_unique" unique ("tenant_id", "organization_id", "account_id", "fingerprint");`);

    this.addSql(`create table "accounting_bank_matches" ("id" uuid not null default gen_random_uuid(), "tenant_id" uuid not null, "organization_id" uuid not null, "bank_line_id" uuid not null, "entry_line_id" uuid not null, "created_by" uuid null, "created_at" timestamptz not null, primary key ("id"));`);
    this.addSql(`create index "accounting_bank_matches_bank_line_idx" on "accounting_bank_matches" ("bank_line_id");`);
    this.addSql(`alter table "accounting_bank_matches" add constraint "accounting_bank_matches_entry_line_unique" unique ("entry_line_id");`);

    this.addSql(`create table "accounting_bill_line_accounts" ("id" uuid not null default gen_random_uuid(), "tenant_id" uuid not null, "organization_id" uuid not null, "bill_line_id" uuid not null, "supplier_id" uuid not null, "account_id" uuid not null, "created_at" timestamptz not null, "updated_at" timestamptz not null, primary key ("id"));`);
    this.addSql(`alter table "accounting_bill_line_accounts" add constraint "accounting_bill_line_accounts_line_unique" unique ("tenant_id", "organization_id", "bill_line_id");`);

    this.addSql(`create table "accounting_postings" ("id" uuid not null default gen_random_uuid(), "tenant_id" uuid not null, "organization_id" uuid not null, "kind" text not null, "source_id" uuid not null, "version" text not null, "status" text not null, "day" date null, "number" text null, "group_id" uuid null, "currency_code" text null, "basis" jsonb not null, "problem" jsonb null, "entry_id" uuid null, "checked_at" timestamptz not null, "created_at" timestamptz not null, "updated_at" timestamptz not null, primary key ("id"));`);
    this.addSql(`create index "accounting_postings_entry_idx" on "accounting_postings" ("entry_id");`);
    this.addSql(`create index "accounting_postings_group_idx" on "accounting_postings" ("group_id");`);
    this.addSql(`create index "accounting_postings_status_idx" on "accounting_postings" ("tenant_id", "organization_id", "status");`);
    this.addSql(`alter table "accounting_postings" add constraint "accounting_postings_source_unique" unique ("tenant_id", "organization_id", "kind", "source_id");`);

    this.addSql(`create table "accounting_settings" ("id" uuid not null default gen_random_uuid(), "tenant_id" uuid not null, "organization_id" uuid not null, "start_day" date not null, "year_start_month" int not null default 1, "accounts" jsonb not null, "method_accounts" jsonb not null, "refreshed_at" timestamptz null, "created_by" uuid null, "created_at" timestamptz not null, "updated_at" timestamptz not null, primary key ("id"));`);
    this.addSql(`alter table "accounting_settings" add constraint "accounting_settings_company_unique" unique ("tenant_id", "organization_id");`);

    // The ledger is turned on together with this module. Tenants made after this get both from encryption.ts.
    for (const map of [...defaultEncryptionMaps, ...ledgerMaps]) this.addSql(buildEncryptionMapBackfillSql(map));
  }

}
