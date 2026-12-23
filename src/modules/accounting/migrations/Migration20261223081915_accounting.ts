import { Migration } from '@mikro-orm/migrations';

export class Migration20261223081915_accounting extends Migration {

  override name = 'Migration20261223081915';

  override up(): void | Promise<void> {
    this.addSql(`alter table "accounting_settings" add "waiting" int not null default 0;`);
    // Our queries are wide and short. Compiling them first (JIT) takes PostgreSQL ten times as long as running them.
    this.addSql(`do $$ begin execute format('alter database %I set jit = off', current_database()); exception when insufficient_privilege then null; end $$;`);
  }

  override down(): void | Promise<void> {
    this.addSql(`alter table "accounting_settings" drop column "waiting";`);
    this.addSql(`do $$ begin execute format('alter database %I reset jit', current_database()); exception when insufficient_privilege then null; end $$;`);
  }

}
