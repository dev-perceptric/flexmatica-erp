import { Migration } from '@mikro-orm/migrations'
import { buildEncryptionMapBackfillSql } from '@open-mercato/shared/lib/encryption/migration-backfill'
import { defaultEncryptionMaps } from '../encryption'

export class Migration20261222172042_approvals extends Migration {

  override name = 'Migration20261222172042';

  override up(): void | Promise<void> {
    this.addSql(`create table "approval_requests" ("id" uuid not null default gen_random_uuid(), "tenant_id" uuid not null, "organization_id" uuid not null, "kind" text not null, "record_id" uuid not null, "status" text not null, "amount" numeric not null, "currency_code" text not null, "note" text null, "reason" text null, "requested_by" uuid null, "requested_at" timestamptz not null, "decided_by" uuid null, "decided_at" timestamptz null, "updated_at" timestamptz not null, primary key ("id"));`);
    this.addSql(`create unique index "approval_requests_one_waiting" on "approval_requests" ("record_id") where "status" = 'waiting';`);
    this.addSql(`create index "approval_requests_status_idx" on "approval_requests" ("tenant_id", "organization_id", "status", "requested_at");`);
    this.addSql(`create index "approval_requests_record_idx" on "approval_requests" ("tenant_id", "organization_id", "kind", "record_id");`);

    this.addSql(`create table "approval_rules" ("id" uuid not null, "tenant_id" uuid not null, "organization_id" uuid not null, "sales_limit" numeric null, "purchase_limit" numeric null, "allow_own" boolean not null default true, "updated_at" timestamptz not null, primary key ("id"));`);

    // Tenants made after this get these from encryption.ts. This is for the ones that are there already.
    for (const map of defaultEncryptionMaps) this.addSql(buildEncryptionMapBackfillSql(map));
  }

  override down(): void {
    this.addSql(`drop table if exists "approval_requests" cascade;`);
    this.addSql(`drop table if exists "approval_rules" cascade;`);
  }

}
