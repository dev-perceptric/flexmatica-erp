import { Migration } from '@mikro-orm/migrations';

export class Migration20261222161436_stock_shipping extends Migration {

  override name = 'Migration20261222161436';

  override up(): void | Promise<void> {
    this.addSql(`create table "stock_return_checks" ("id" uuid not null default gen_random_uuid(), "tenant_id" uuid not null, "organization_id" uuid not null, "return_id" uuid not null, "order_id" uuid not null, "lines" jsonb not null, "checked_by" uuid null, "created_at" timestamptz not null, "updated_at" timestamptz not null, primary key ("id"));`);
    this.addSql(`create index "stock_return_checks_order_idx" on "stock_return_checks" ("tenant_id", "organization_id", "order_id");`);
    this.addSql(`alter table "stock_return_checks" add constraint "stock_return_checks_return_unique" unique ("tenant_id", "organization_id", "return_id");`);
  }

  override down(): void | Promise<void> {
    this.addSql(`drop table if exists "stock_return_checks" cascade;`);
  }

}
