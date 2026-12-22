# Feature map

Every page in the app, opened by `tests/clone/pages.mjs` on 22 December 2026.

- 309 pages opened, with no crashes and no server error pages.
- 31 of them had no sample record, so they were opened with an ID that doesn't exist. We know they load. We haven't seen them with real data.
- One page opens but can't show its details: `/backend/events/[id]`.

## On a phone

- `/backend/instances/[id]` crashes with "Something went wrong". It works on a computer. This is a bug in Open Mercato 0.10.1.
- 28 pages are wider than the screen, so people have to scroll sideways. Most warehouse pages are on this list: stock, lots, locations, receiving, putaway and zones.

## Pages by area

| Area | Pages |
|---|---|
| staff | 36 |
| config | 34 |
| Portal | 19 |
| eudr | 16 |
| wms | 15 |
| warranty_claims | 14 |
| Public pages | 14 |
| customers | 13 |
| sales | 12 |
| catalog | 11 |
| checkout | 10 |
| entities | 8 |
| customer_accounts | 7 |
| directory | 7 |
| resources | 6 |
| feature-toggles | 5 |
| definitions | 4 |
| inbox-ops | 4 |
| profile | 4 |
| currencies | 3 |
| devices | 3 |
| documents | 3 |
| exchange-rates | 3 |
| instances | 3 |
| integrations | 3 |
| messages | 3 |
| planner | 3 |
| push_notifications | 3 |
| roles | 3 |
| rules | 3 |
| sets | 3 |
| users | 3 |
| webhooks | 3 |
| api-keys | 2 |
| communication_channels | 2 |
| data-sync | 2 |
| events | 2 |
| logs | 2 |
| storage | 2 |
| tasks | 2 |
| Home | 1 |
| audit-logs | 1 |
| auth | 1 |
| calendar | 1 |
| customer-tasks | 1 |
| docs | 1 |
| notifications | 1 |
| payment-gateways | 1 |
| phone_calls | 1 |
| query-indexes | 1 |
| settings | 1 |
| shipping-carriers | 1 |
| sidebar-customization | 1 |
| work-inbox | 1 |

## Pages with a note

| Page | Note |
|---|---|
| `/backend/config/ai-assistant/playground` | Needs an AI key |
| `/backend/definitions/[id]` | Works. It asks for a draft that does not exist yet |
| `/backend/events/[id]` | Page opens, but its details fail to load. This is a bug in Open Mercato 0.10.1 |
| `/backend/messages/[id]` | Works. The sample message is private to another user, so access is refused |
| `/checkout-demo` | A demo page that expects a signed-in user |
| `/login` | Works. It checks for an existing session first |
| `/pay/[slug]` | Works. The sample payment links are still drafts, so they are not public |

## Opened without a real record

- `/[orgSlug]/portal/claims/[id]`
- `/[orgSlug]/portal/support/[id]`
- `/[orgSlug]/portal/tasks/[id]`
- `/[orgSlug]/portal/time-reports/[id]`
- `/backend/checkout/transactions/[id]`
- `/backend/communication_channels/channels/[id]`
- `/backend/config/ai-assistant/pending-actions/[id]`
- `/backend/config/ai-assistant/runs/[id]`
- `/backend/devices/[id]`
- `/backend/documents/[id]`
- `/backend/entities/user/[entityId]/records/[recordId]`
- `/backend/eudr/evidence-submissions/[id]`
- `/backend/eudr/plots/[id]`
- `/backend/eudr/product-mappings/[id]`
- `/backend/eudr/risk-assessments/[id]`
- `/backend/eudr/statements/[id]`
- `/backend/exchange-rates/[id]`
- `/backend/inbox-ops/proposals/[id]`
- `/backend/integrations/bundle/[id]`
- `/backend/logs/[id]`
- `/backend/push_notifications/[id]`
- `/backend/sets/[id]`
- `/backend/storage/attachments/[id]/sections/[anchorKey]`
- `/backend/warranty_claims/registrations/[id]/edit`
- `/backend/warranty_claims/troubleshooting-guides/[id]/edit`
- `/backend/warranty_claims/vendor-policies/[id]/edit`
- `/messages/view/[token]`
- `/pay/[slug]/cancel/[transactionId]`
- `/pay/[slug]/success/[transactionId]`
- `/quote/[token]`
- `/reset/[token]`

## Full list

- `/[orgSlug]/portal`
- `/[orgSlug]/portal/claims`
- `/[orgSlug]/portal/claims/[id]`
- `/[orgSlug]/portal/claims/new`
- `/[orgSlug]/portal/dashboard`
- `/[orgSlug]/portal/invite`
- `/[orgSlug]/portal/login`
- `/[orgSlug]/portal/magic-link`
- `/[orgSlug]/portal/profile`
- `/[orgSlug]/portal/reset-password`
- `/[orgSlug]/portal/signup`
- `/[orgSlug]/portal/support`
- `/[orgSlug]/portal/support/[id]`
- `/[orgSlug]/portal/support/new`
- `/[orgSlug]/portal/tasks`
- `/[orgSlug]/portal/tasks/[id]`
- `/[orgSlug]/portal/time-reports`
- `/[orgSlug]/portal/time-reports/[id]`
- `/[orgSlug]/portal/verify`
- `/backend`
- `/backend/api-keys`
- `/backend/api-keys/create`
- `/backend/audit-logs`
- `/backend/auth/profile`
- `/backend/calendar`
- `/backend/catalog/categories`
- `/backend/catalog/categories/[id]/edit`
- `/backend/catalog/categories/create`
- `/backend/catalog/prices`
- `/backend/catalog/prices/[id]/edit`
- `/backend/catalog/prices/create`
- `/backend/catalog/products`
- `/backend/catalog/products/[id]`
- `/backend/catalog/products/[productId]/variants/[variantId]`
- `/backend/catalog/products/[productId]/variants/create`
- `/backend/catalog/products/create`
- `/backend/checkout`
- `/backend/checkout/pay-links`
- `/backend/checkout/pay-links/[id]`
- `/backend/checkout/pay-links/create`
- `/backend/checkout/templates`
- `/backend/checkout/templates/[id]`
- `/backend/checkout/templates/[id]/preview`
- `/backend/checkout/templates/create`
- `/backend/checkout/transactions`
- `/backend/checkout/transactions/[id]`
- `/backend/communication_channels/channels`
- `/backend/communication_channels/channels/[id]`
- `/backend/config/ai-assistant`
- `/backend/config/ai-assistant/agents`
- `/backend/config/ai-assistant/allowlist`
- `/backend/config/ai-assistant/legacy`
- `/backend/config/ai-assistant/moderation-flags`
- `/backend/config/ai-assistant/pending-actions`
- `/backend/config/ai-assistant/pending-actions/[id]`
- `/backend/config/ai-assistant/playground`
- `/backend/config/ai-assistant/runs`
- `/backend/config/ai-assistant/runs/[id]`
- `/backend/config/ai-assistant/settings`
- `/backend/config/ai-assistant/usage`
- `/backend/config/attachments`
- `/backend/config/cache`
- `/backend/config/catalog`
- `/backend/config/currency-fetching`
- `/backend/config/customers`
- `/backend/config/customers/deals`
- `/backend/config/customers/pipeline-stages`
- `/backend/config/dictionaries`
- `/backend/config/encryption`
- `/backend/config/module-telemetry`
- `/backend/config/notifications`
- `/backend/config/sales`
- `/backend/config/scheduled-jobs`
- `/backend/config/scheduled-jobs/[id]`
- `/backend/config/scheduled-jobs/[id]/edit`
- `/backend/config/scheduled-jobs/new`
- `/backend/config/search`
- `/backend/config/settings`
- `/backend/config/system-status`
- `/backend/config/translations`
- `/backend/config/wms`
- `/backend/config/workflows`
- `/backend/currencies`
- `/backend/currencies/[id]`
- `/backend/currencies/create`
- `/backend/customer_accounts/roles`
- `/backend/customer_accounts/roles/[id]`
- `/backend/customer_accounts/roles/create`
- `/backend/customer_accounts/settings`
- `/backend/customer_accounts/settings/domain`
- `/backend/customer_accounts/users`
- `/backend/customer_accounts/users/[id]`
- `/backend/customer-tasks`
- `/backend/customers/companies`
- `/backend/customers/companies-v2/[id]`
- `/backend/customers/companies/[id]`
- `/backend/customers/companies/create`
- `/backend/customers/deals`
- `/backend/customers/deals/[id]`
- `/backend/customers/deals/create`
- `/backend/customers/deals/map`
- `/backend/customers/deals/pipeline`
- `/backend/customers/people`
- `/backend/customers/people-v2/[id]`
- `/backend/customers/people/[id]`
- `/backend/customers/people/create`
- `/backend/data-sync`
- `/backend/data-sync/runs/[id]`
- `/backend/definitions`
- `/backend/definitions/[id]`
- `/backend/definitions/create`
- `/backend/definitions/visual-editor`
- `/backend/devices`
- `/backend/devices/[id]`
- `/backend/devices/create`
- `/backend/directory/branding`
- `/backend/directory/organizations`
- `/backend/directory/organizations/[id]/edit`
- `/backend/directory/organizations/create`
- `/backend/directory/tenants`
- `/backend/directory/tenants/[id]/edit`
- `/backend/directory/tenants/create`
- `/backend/docs`
- `/backend/documents`
- `/backend/documents/[id]`
- `/backend/documents/templates`
- `/backend/entities/system`
- `/backend/entities/system/[entityId]`
- `/backend/entities/user`
- `/backend/entities/user/[entityId]`
- `/backend/entities/user/[entityId]/records`
- `/backend/entities/user/[entityId]/records/[recordId]`
- `/backend/entities/user/[entityId]/records/create`
- `/backend/entities/user/create`
- `/backend/eudr`
- `/backend/eudr/evidence-submissions`
- `/backend/eudr/evidence-submissions/[id]`
- `/backend/eudr/evidence-submissions/create`
- `/backend/eudr/plots`
- `/backend/eudr/plots/[id]`
- `/backend/eudr/plots/create`
- `/backend/eudr/product-mappings`
- `/backend/eudr/product-mappings/[id]`
- `/backend/eudr/product-mappings/create`
- `/backend/eudr/risk-assessments`
- `/backend/eudr/risk-assessments/[id]`
- `/backend/eudr/risk-assessments/create`
- `/backend/eudr/statements`
- `/backend/eudr/statements/[id]`
- `/backend/eudr/statements/create`
- `/backend/events`
- `/backend/events/[id]`
- `/backend/exchange-rates`
- `/backend/exchange-rates/[id]`
- `/backend/exchange-rates/create`
- `/backend/feature-toggles/global`
- `/backend/feature-toggles/global/[id]`
- `/backend/feature-toggles/global/[id]/edit`
- `/backend/feature-toggles/global/create`
- `/backend/feature-toggles/overrides`
- `/backend/inbox-ops`
- `/backend/inbox-ops/log`
- `/backend/inbox-ops/proposals/[id]`
- `/backend/inbox-ops/settings`
- `/backend/instances`
- `/backend/instances/[id]`
- `/backend/instances/failure-queue`
- `/backend/integrations`
- `/backend/integrations/[id]`
- `/backend/integrations/bundle/[id]`
- `/backend/logs`
- `/backend/logs/[id]`
- `/backend/messages`
- `/backend/messages/[id]`
- `/backend/messages/compose`
- `/backend/notifications/user-preferences`
- `/backend/payment-gateways`
- `/backend/phone_calls`
- `/backend/planner/availability-rulesets`
- `/backend/planner/availability-rulesets/[id]`
- `/backend/planner/availability-rulesets/create`
- `/backend/profile`
- `/backend/profile/change-password`
- `/backend/profile/communication-channels`
- `/backend/profile/notification-preferences`
- `/backend/push_notifications`
- `/backend/push_notifications/[id]`
- `/backend/push_notifications/send`
- `/backend/query-indexes`
- `/backend/resources/resource-types`
- `/backend/resources/resource-types/[id]/edit`
- `/backend/resources/resource-types/create`
- `/backend/resources/resources`
- `/backend/resources/resources/[id]`
- `/backend/resources/resources/create`
- `/backend/roles`
- `/backend/roles/[id]/edit`
- `/backend/roles/create`
- `/backend/rules`
- `/backend/rules/[id]`
- `/backend/rules/create`
- `/backend/sales/channels`
- `/backend/sales/channels/[channelId]/edit`
- `/backend/sales/channels/[channelId]/offers/[offerId]/edit`
- `/backend/sales/channels/[channelId]/offers/create`
- `/backend/sales/channels/create`
- `/backend/sales/channels/offers`
- `/backend/sales/documents/[id]`
- `/backend/sales/documents/create`
- `/backend/sales/orders`
- `/backend/sales/orders/[id]`
- `/backend/sales/quotes`
- `/backend/sales/quotes/[id]`
- `/backend/sets`
- `/backend/sets/[id]`
- `/backend/sets/create`
- `/backend/settings`
- `/backend/shipping-carriers/create`
- `/backend/sidebar-customization`
- `/backend/staff/leave-requests`
- `/backend/staff/leave-requests/[id]`
- `/backend/staff/leave-requests/create`
- `/backend/staff/my-availability`
- `/backend/staff/my-leave-requests`
- `/backend/staff/my-leave-requests/[id]`
- `/backend/staff/my-leave-requests/create`
- `/backend/staff/profile/create`
- `/backend/staff/team-members`
- `/backend/staff/team-members/[id]`
- `/backend/staff/team-members/create`
- `/backend/staff/team-roles`
- `/backend/staff/team-roles/[id]/edit`
- `/backend/staff/team-roles/create`
- `/backend/staff/teams`
- `/backend/staff/teams/[id]/edit`
- `/backend/staff/teams/create`
- `/backend/staff/time-tracking`
- `/backend/staff/time-tracking/board`
- `/backend/staff/time-tracking/entries`
- `/backend/staff/time-tracking/projects`
- `/backend/staff/time-tracking/projects/[id]`
- `/backend/staff/time-tracking/projects/[id]/board`
- `/backend/staff/time-tracking/projects/[id]/edit`
- `/backend/staff/time-tracking/projects/create`
- `/backend/staff/time-tracking/reports`
- `/backend/staff/time-tracking/reports/[id]`
- `/backend/staff/time-tracking/reports/create`
- `/backend/staff/time-tracking/settings`
- `/backend/staff/time-tracking/support`
- `/backend/staff/time-tracking/timesheet`
- `/backend/staff/timesheets`
- `/backend/staff/timesheets/projects`
- `/backend/staff/timesheets/projects/[id]`
- `/backend/staff/timesheets/projects/[id]/edit`
- `/backend/staff/timesheets/projects/create`
- `/backend/storage/attachments`
- `/backend/storage/attachments/[id]/sections/[anchorKey]`
- `/backend/tasks`
- `/backend/tasks/[id]`
- `/backend/users`
- `/backend/users/[id]/edit`
- `/backend/users/create`
- `/backend/warranty_claims`
- `/backend/warranty_claims/[id]`
- `/backend/warranty_claims/[id]/edit`
- `/backend/warranty_claims/create`
- `/backend/warranty_claims/registrations`
- `/backend/warranty_claims/registrations/[id]/edit`
- `/backend/warranty_claims/registrations/create`
- `/backend/warranty_claims/settings`
- `/backend/warranty_claims/troubleshooting-guides`
- `/backend/warranty_claims/troubleshooting-guides/[id]/edit`
- `/backend/warranty_claims/troubleshooting-guides/create`
- `/backend/warranty_claims/vendor-policies`
- `/backend/warranty_claims/vendor-policies/[id]/edit`
- `/backend/warranty_claims/vendor-policies/create`
- `/backend/webhooks`
- `/backend/webhooks/[id]`
- `/backend/webhooks/create`
- `/backend/wms`
- `/backend/wms/asns`
- `/backend/wms/asns/[id]`
- `/backend/wms/inventory`
- `/backend/wms/location/[id]`
- `/backend/wms/locations`
- `/backend/wms/lot/[id]`
- `/backend/wms/lots`
- `/backend/wms/movements`
- `/backend/wms/putaway`
- `/backend/wms/receiving`
- `/backend/wms/reservations`
- `/backend/wms/sku/[id]`
- `/backend/wms/warehouses`
- `/backend/wms/zones`
- `/backend/work-inbox`
- `/checkout-demo`
- `/docs/api`
- `/login`
- `/messages/view/[token]`
- `/onboarding`
- `/onboarding/preparing`
- `/pay/[slug]`
- `/pay/[slug]/cancel/[transactionId]`
- `/pay/[slug]/success/[transactionId]`
- `/privacy`
- `/quote/[token]`
- `/reset`
- `/reset/[token]`
- `/terms`
