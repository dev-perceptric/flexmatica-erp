import { Migration } from '@mikro-orm/migrations'

const WIDGET = 'reports.dashboard.attention'

/**
 * Puts the "Needs attention" list on the home page of companies that already exist. New companies get it on their own.
 * The home page only sorts by `order`, so -1 is the first place, and it numbers everything again when it is opened.
 */
export class Migration20261222193000_reports extends Migration {

  override name = 'Migration20261222193000';

  override up(): void | Promise<void> {
    this.addSql(`do $$ begin
      if to_regclass('dashboard_role_widgets') is null or to_regclass('dashboard_layouts') is null then return; end if;
      update dashboard_role_widgets set widget_ids_json = widget_ids_json || '["${WIDGET}"]'::jsonb
        where deleted_at is null and jsonb_typeof(widget_ids_json) = 'array' and not widget_ids_json @> '["${WIDGET}"]'::jsonb;
      update dashboard_layouts set layout_json = jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'widgetId', '${WIDGET}', 'order', -1, 'priority', -1, 'size', 'lg')) || layout_json
        where deleted_at is null and jsonb_typeof(layout_json) = 'array' and not layout_json @> '[{"widgetId": "${WIDGET}"}]'::jsonb;
    end $$;`);
  }

  override down(): void | Promise<void> {
    this.addSql(`update dashboard_role_widgets set widget_ids_json = widget_ids_json - '${WIDGET}' where jsonb_typeof(widget_ids_json) = 'array';`);
    this.addSql(`update dashboard_layouts set layout_json = coalesce((select jsonb_agg(item) from jsonb_array_elements(layout_json) item where item->>'widgetId' <> '${WIDGET}'), '[]'::jsonb) where jsonb_typeof(layout_json) = 'array';`);
  }

}
