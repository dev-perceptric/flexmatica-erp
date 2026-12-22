# staff — Active extension bindings

[Back to module index](index.md)

## Active extension bindings

| Activation | Kind | Host | Contribution kinds | Phases | Bridge | Source |
|---|---|---|---|---|---|---|
| api-route:staff/timesheets/time-entries:GET:api-interceptor-bridge | api-interceptor-bridge | api-route:staff/timesheets/time-entries GET @staff | api-interceptor | before | apiRoutes:/staff/timesheets/time-entries | [api/timesheets/time-entries/route.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/api/timesheets/time-entries/route.ts) |
| entity:staff:staff_time_entry:crud-response-enricher | crud-response-enricher | entity:staff:staff_time_entry @staff | response-enricher | — | — | [api/timesheets/time-entries/route.ts:478](../../../../node_modules/@open-mercato/core/src/modules/staff/api/timesheets/time-entries/route.ts#L478) |
| entity:staff:staff_time_project:crud-response-enricher | crud-response-enricher | entity:staff:staff_time_project @staff | response-enricher | — | — | [api/timesheets/time-projects/route.ts:360](../../../../node_modules/@open-mercato/core/src/modules/staff/api/timesheets/time-projects/route.ts#L360) |
| entity:staff:staff_time_report:crud-response-enricher | crud-response-enricher | entity:staff:staff_time_report @staff | response-enricher | — | — | [api/timesheets/reports/route.ts:277](../../../../node_modules/@open-mercato/core/src/modules/staff/api/timesheets/reports/route.ts#L277) |
| entity:staff:staff_time_task:crud-response-enricher | crud-response-enricher | entity:staff:staff_time_task @staff | response-enricher | — | — | [api/timesheets/tasks/route.ts:404](../../../../node_modules/@open-mercato/core/src/modules/staff/api/timesheets/tasks/route.ts#L404) |
| widget-spot:dashboard:staff.timesheets.hoursByProject:dashboard-host-consumer | dashboard-host-consumer | widget-spot:dashboard:staff.timesheets.hoursByProject @framework | widget | — | hosts:framework.dashboard | packages/ui/src |
| widget-spot:dashboard:staff.timesheets.timeReporting:dashboard-host-consumer | dashboard-host-consumer | widget-spot:dashboard:staff.timesheets.timeReporting @framework | widget | — | hosts:framework.dashboard | packages/ui/src |
| widget-spot:data-table:staff.time_entries.list:footer:widget-injection-consumer | widget-injection-consumer | widget-spot:data-table:staff.time_entries.list:footer @staff | widget, data-table, crud-form | — | hosts:timeEntriesTable.footer | [extension-points.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/extension-points.ts) |
| widget-spot:staff.time_tracking.settings:tabs:widget-injection-consumer | widget-injection-consumer | widget-spot:staff.time_tracking.settings:tabs @staff | widget, data-table, crud-form | — | hosts:timeTrackingSettingsTabs | [extension-points.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/extension-points.ts) |

<!-- end module facts section: staff/active-extension-bindings -->
