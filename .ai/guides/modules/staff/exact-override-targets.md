# staff — Exact override targets

[Back to module index](index.md)

## Exact override targets

### acl

| Domain | Path / key | Supported modes | Referenced fact | Source |
|---|---|---|---|---|
| acl | `overrides.acl.features["staff.leave_requests.manage"]` | disable-replace | aclFeatures:staff.leave_requests.manage | [acl.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/acl.ts) |
| acl | `overrides.acl.features["staff.leave_requests.send"]` | disable-replace | aclFeatures:staff.leave_requests.send | [acl.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/acl.ts) |
| acl | `overrides.acl.features["staff.manage_team"]` | disable-replace | aclFeatures:staff.manage_team | [acl.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/acl.ts) |
| acl | `overrides.acl.features["staff.my_availability.manage"]` | disable-replace | aclFeatures:staff.my_availability.manage | [acl.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/acl.ts) |
| acl | `overrides.acl.features["staff.my_availability.unavailability"]` | disable-replace | aclFeatures:staff.my_availability.unavailability | [acl.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/acl.ts) |
| acl | `overrides.acl.features["staff.my_availability.view"]` | disable-replace | aclFeatures:staff.my_availability.view | [acl.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/acl.ts) |
| acl | `overrides.acl.features["staff.my_leave_requests.send"]` | disable-replace | aclFeatures:staff.my_leave_requests.send | [acl.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/acl.ts) |
| acl | `overrides.acl.features["staff.my_leave_requests.view"]` | disable-replace | aclFeatures:staff.my_leave_requests.view | [acl.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/acl.ts) |
| acl | `overrides.acl.features["staff.timesheets.approve"]` | disable-replace | aclFeatures:staff.timesheets.approve | [acl.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/acl.ts) |
| acl | `overrides.acl.features["staff.timesheets.lock"]` | disable-replace | aclFeatures:staff.timesheets.lock | [acl.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/acl.ts) |
| acl | `overrides.acl.features["staff.timesheets.manage_all"]` | disable-replace | aclFeatures:staff.timesheets.manage_all | [acl.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/acl.ts) |
| acl | `overrides.acl.features["staff.timesheets.manage_own"]` | disable-replace | aclFeatures:staff.timesheets.manage_own | [acl.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/acl.ts) |
| acl | `overrides.acl.features["staff.timesheets.projects.manage"]` | disable-replace | aclFeatures:staff.timesheets.projects.manage | [acl.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/acl.ts) |
| acl | `overrides.acl.features["staff.timesheets.projects.view"]` | disable-replace | aclFeatures:staff.timesheets.projects.view | [acl.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/acl.ts) |
| acl | `overrides.acl.features["staff.timesheets.rates.view"]` | disable-replace | aclFeatures:staff.timesheets.rates.view | [acl.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/acl.ts) |
| acl | `overrides.acl.features["staff.timesheets.reports.manage"]` | disable-replace | aclFeatures:staff.timesheets.reports.manage | [acl.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/acl.ts) |
| acl | `overrides.acl.features["staff.timesheets.reports.unlock"]` | disable-replace | aclFeatures:staff.timesheets.reports.unlock | [acl.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/acl.ts) |
| acl | `overrides.acl.features["staff.timesheets.reports.view"]` | disable-replace | aclFeatures:staff.timesheets.reports.view | [acl.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/acl.ts) |
| acl | `overrides.acl.features["staff.timesheets.settings.manage"]` | disable-replace | aclFeatures:staff.timesheets.settings.manage | [acl.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/acl.ts) |
| acl | `overrides.acl.features["staff.timesheets.tasks.manage"]` | disable-replace | aclFeatures:staff.timesheets.tasks.manage | [acl.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/acl.ts) |
| acl | `overrides.acl.features["staff.timesheets.tasks.view"]` | disable-replace | aclFeatures:staff.timesheets.tasks.view | [acl.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/acl.ts) |
| acl | `overrides.acl.features["staff.timesheets.view"]` | disable-replace | aclFeatures:staff.timesheets.view | [acl.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/acl.ts) |
| acl | `overrides.acl.features["staff.view"]` | disable-replace | aclFeatures:staff.view | [acl.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/acl.ts) |

### ai

| Domain | Path / key | Supported modes | Referenced fact | Source |
|---|---|---|---|---|
| ai | `overrides.ai.agents["staff.time_tracking_assistant"]` | disable-replace | aiAgents:staff.time_tracking_assistant | [ai-agents.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/ai-agents.ts) |
| ai | `overrides.ai.tools["staff.draft_client_report"]` | disable-replace | aiTools:staff.draft_client_report | [ai-tools/time-tracking-pack.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/ai-tools/time-tracking-pack.ts) |
| ai | `overrides.ai.tools["staff.find_missing_days"]` | disable-replace | aiTools:staff.find_missing_days | [ai-tools/time-tracking-pack.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/ai-tools/time-tracking-pack.ts) |
| ai | `overrides.ai.tools["staff.log_time"]` | disable-replace | aiTools:staff.log_time | [ai-tools/time-tracking-pack.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/ai-tools/time-tracking-pack.ts) |
| ai | `overrides.ai.tools["staff.start_timer"]` | disable-replace | aiTools:staff.start_timer | [ai-tools/time-tracking-pack.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/ai-tools/time-tracking-pack.ts) |
| ai | `overrides.ai.tools["staff.stop_timer"]` | disable-replace | aiTools:staff.stop_timer | [ai-tools/time-tracking-pack.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/ai-tools/time-tracking-pack.ts) |
| ai | `overrides.ai.tools["staff.summarize_week"]` | disable-replace | aiTools:staff.summarize_week | [ai-tools/time-tracking-pack.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/ai-tools/time-tracking-pack.ts) |

### cli

| Domain | Path / key | Supported modes | Referenced fact | Source |
|---|---|---|---|---|
| cli | `overrides.cli["migrate-project-codes"]` | disable-replace | cliCommands:migrate-project-codes | [cli.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/cli.ts) |
| cli | `overrides.cli["seed-activity-types"]` | disable-replace | cliCommands:seed-activity-types | [cli.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/cli.ts) |
| cli | `overrides.cli["seed-address-types"]` | disable-replace | cliCommands:seed-address-types | [cli.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/cli.ts) |
| cli | `overrides.cli["seed-examples"]` | disable-replace | cliCommands:seed-examples | [cli.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/cli.ts) |
| cli | `overrides.cli["seed-support-defaults"]` | disable-replace | cliCommands:seed-support-defaults | [cli.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/cli.ts) |
| cli | `overrides.cli["seed-time-tracking-examples"]` | disable-replace | cliCommands:seed-time-tracking-examples | [cli.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/cli.ts) |
| cli | `overrides.cli["seed-timesheets-widgets"]` | disable-replace | cliCommands:seed-timesheets-widgets | [cli.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/cli.ts) |
| cli | `overrides.cli["timesheets:recalculate"]` | disable-replace | cliCommands:timesheets:recalculate | [cli.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/cli.ts) |

### di

| Domain | Path / key | Supported modes | Referenced fact | Source |
|---|---|---|---|---|
| di | `overrides.di["availabilityAccessResolver"]` | disable-replace | ownedContracts.di-registration:availabilityAccessResolver | [di.ts:143](../../../../node_modules/@open-mercato/core/src/modules/staff/di.ts#L143) |
| di | `overrides.di["timeBillabilityResolver"]` | disable-replace | ownedContracts.di-registration:timeBillabilityResolver | [di.ts:147](../../../../node_modules/@open-mercato/core/src/modules/staff/di.ts#L147) |
| di | `overrides.di["timeCapacityResolver"]` | disable-replace | ownedContracts.di-registration:timeCapacityResolver | [di.ts:148](../../../../node_modules/@open-mercato/core/src/modules/staff/di.ts#L148) |
| di | `overrides.di["timeOverlapPolicyResolver"]` | disable-replace | ownedContracts.di-registration:timeOverlapPolicyResolver | [di.ts:149](../../../../node_modules/@open-mercato/core/src/modules/staff/di.ts#L149) |
| di | `overrides.di["timeProjectCodeResolver"]` | disable-replace | ownedContracts.di-registration:timeProjectCodeResolver | [di.ts:150](../../../../node_modules/@open-mercato/core/src/modules/staff/di.ts#L150) |
| di | `overrides.di["timeRateResolver"]` | disable-replace | ownedContracts.di-registration:timeRateResolver | [di.ts:146](../../../../node_modules/@open-mercato/core/src/modules/staff/di.ts#L146) |
| di | `overrides.di["timeRoundingResolver"]` | disable-replace | ownedContracts.di-registration:timeRoundingResolver | [di.ts:145](../../../../node_modules/@open-mercato/core/src/modules/staff/di.ts#L145) |
| di | `overrides.di["timeTrackingAccessResolver"]` | disable-replace | ownedContracts.di-registration:timeTrackingAccessResolver | [di.ts:144](../../../../node_modules/@open-mercato/core/src/modules/staff/di.ts#L144) |

### encryption

| Domain | Path / key | Supported modes | Referenced fact | Source |
|---|---|---|---|---|
| encryption | `overrides.encryption.maps["staff:staff_leave_request"]` | disable-replace | ownedContracts.encryption:staff:staff_leave_request | [encryption.ts:4](../../../../node_modules/@open-mercato/core/src/modules/staff/encryption.ts#L4) |
| encryption | `overrides.encryption.maps["staff:staff_support_ticket"]` | disable-replace | ownedContracts.encryption:staff:staff_support_ticket | [encryption.ts:12](../../../../node_modules/@open-mercato/core/src/modules/staff/encryption.ts#L12) |

### enrichers

| Domain | Path / key | Supported modes | Referenced fact | Source |
|---|---|---|---|---|
| enrichers | `overrides.enrichers["staff.timesheets-projects-portfolio"]` | disable-replace | extensionSurfaces.contributions:staff.timesheets-projects-portfolio | [data/enrichers.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/data/enrichers.ts) |
| enrichers | `overrides.enrichers["staff.timesheets-reports"]` | disable-replace | extensionSurfaces.contributions:staff.timesheets-reports | [data/enrichers.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/data/enrichers.ts) |
| enrichers | `overrides.enrichers["staff.timesheets-tasks-assignment"]` | disable-replace | extensionSurfaces.contributions:staff.timesheets-tasks-assignment | [data/enrichers.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/data/enrichers.ts) |
| enrichers | `overrides.enrichers["staff.timesheets-tasks-context"]` | disable-replace | extensionSurfaces.contributions:staff.timesheets-tasks-context | [data/enrichers.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/data/enrichers.ts) |
| enrichers | `overrides.enrichers["staff.timesheets-tasks-rollup"]` | disable-replace | extensionSurfaces.contributions:staff.timesheets-tasks-rollup | [data/enrichers.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/data/enrichers.ts) |
| enrichers | `overrides.enrichers["staff.timesheets-tasks-support-ticket"]` | disable-replace | extensionSurfaces.contributions:staff.timesheets-tasks-support-ticket | [data/enrichers.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/data/enrichers.ts) |
| enrichers | `overrides.enrichers["staff.timesheets-tasks-tags"]` | disable-replace | extensionSurfaces.contributions:staff.timesheets-tasks-tags | [data/enrichers.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/data/enrichers.ts) |
| enrichers | `overrides.enrichers["staff.timesheets-time-entries"]` | disable-replace | extensionSurfaces.contributions:staff.timesheets-time-entries | [data/enrichers.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/data/enrichers.ts) |

### events

| Domain | Path / key | Supported modes | Referenced fact | Source |
|---|---|---|---|---|
| events | `overrides.events.subscribers["staff:support-portal-comment-created"]` | disable-replace | extensionSurfaces.contributions:staff:support-portal-comment-created | [subscribers/support-portal-comment-created.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/subscribers/support-portal-comment-created.ts) |
| events | `overrides.events.subscribers["staff:support-portal-comment-deleted"]` | disable-replace | extensionSurfaces.contributions:staff:support-portal-comment-deleted | [subscribers/support-portal-comment-deleted.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/subscribers/support-portal-comment-deleted.ts) |
| events | `overrides.events.subscribers["staff:support-portal-comment-updated"]` | disable-replace | extensionSurfaces.contributions:staff:support-portal-comment-updated | [subscribers/support-portal-comment-updated.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/subscribers/support-portal-comment-updated.ts) |
| events | `overrides.events.subscribers["staff:support-portal-status-column-updated"]` | disable-replace | extensionSurfaces.contributions:staff:support-portal-status-column-updated | [subscribers/support-portal-status-column-updated.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/subscribers/support-portal-status-column-updated.ts) |
| events | `overrides.events.subscribers["staff:support-portal-task-status-changed"]` | disable-replace | extensionSurfaces.contributions:staff:support-portal-task-status-changed | [subscribers/support-portal-task-status-changed.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/subscribers/support-portal-task-status-changed.ts) |
| events | `overrides.events.subscribers["staff:support-portal-task-updated"]` | disable-replace | extensionSurfaces.contributions:staff:support-portal-task-updated | [subscribers/support-portal-task-updated.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/subscribers/support-portal-task-updated.ts) |
| events | `overrides.events.subscribers["staff:support-ticket-created-notification"]` | disable-replace | extensionSurfaces.contributions:staff:support-ticket-created-notification | [subscribers/support-ticket-created-notification.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/subscribers/support-ticket-created-notification.ts) |
| events | `overrides.events.subscribers["staff:support-ticket-customer-replied-notification"]` | disable-replace | extensionSurfaces.contributions:staff:support-ticket-customer-replied-notification | [subscribers/support-ticket-customer-replied-notification.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/subscribers/support-ticket-customer-replied-notification.ts) |
| events | `overrides.events.subscribers["staff:support-ticket-unnotified-clear"]` | disable-replace | extensionSurfaces.contributions:staff:support-ticket-unnotified-clear | [subscribers/support-ticket-unnotified-clear.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/subscribers/support-ticket-unnotified-clear.ts) |
| events | `overrides.events.subscribers["staff:time-project-access-requested-notification"]` | disable-replace | extensionSurfaces.contributions:staff:time-project-access-requested-notification | [subscribers/time-project-access-requested-notification.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/subscribers/time-project-access-requested-notification.ts) |
| events | `overrides.events.subscribers["staff:time-project-budget-threshold-notification"]` | disable-replace | extensionSurfaces.contributions:staff:time-project-budget-threshold-notification | [subscribers/time-project-budget-threshold-notification.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/subscribers/time-project-budget-threshold-notification.ts) |
| events | `overrides.events.subscribers["staff:time-report-approved-notification"]` | disable-replace | extensionSurfaces.contributions:staff:time-report-approved-notification | [subscribers/time-report-approved-notification.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/subscribers/time-report-approved-notification.ts) |
| events | `overrides.events.subscribers["staff:time-report-portal-broadcast"]` | disable-replace | extensionSurfaces.contributions:staff:time-report-portal-broadcast | [subscribers/time-report-portal-broadcast.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/subscribers/time-report-portal-broadcast.ts) |
| events | `overrides.events.subscribers["staff:time-task-assignee-notification"]` | disable-replace | extensionSurfaces.contributions:staff:time-task-assignee-notification | [subscribers/time-task-assignee-notification.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/subscribers/time-task-assignee-notification.ts) |

### interceptors

| Domain | Path / key | Supported modes | Referenced fact | Source |
|---|---|---|---|---|
| interceptors | `overrides.interceptors["staff.timesheets.self-scope-time-entries"]` | disable-replace | extensionSurfaces.contributions:staff.timesheets.self-scope-time-entries | [api/interceptors.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/api/interceptors.ts) |
| interceptors | `overrides.interceptors["staff.timesheets.self-scope-widget-data"]` | disable-replace | extensionSurfaces.contributions:staff.timesheets.self-scope-widget-data | [api/interceptors.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/api/interceptors.ts) |

### notifications

| Domain | Path / key | Supported modes | Referenced fact | Source |
|---|---|---|---|---|
| notifications | `overrides.notifications.handlers["staff.time-report-approved-event"]` | disable-replace | extensionSurfaces.contributions:staff.time-report-approved-event | [notifications.handlers.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/notifications.handlers.ts) |
| notifications | `overrides.notifications.handlers["staff.time-report-ready-for-approval-event"]` | disable-replace | extensionSurfaces.contributions:staff.time-report-ready-for-approval-event | [notifications.handlers.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/notifications.handlers.ts) |
| notifications | `overrides.notifications.handlers["staff.timer-running-long-toast"]` | disable-replace | extensionSurfaces.contributions:staff.timer-running-long-toast | [notifications.handlers.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/notifications.handlers.ts) |
| notifications | `overrides.notifications.handlers["staff.timesheet-period-incomplete-event"]` | disable-replace | extensionSurfaces.contributions:staff.timesheet-period-incomplete-event | [notifications.handlers.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/notifications.handlers.ts) |
| notifications | `overrides.notifications.types["staff.leave_request.approved"]` | disable-replace | notifications:staff.leave_request.approved | [notifications.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/notifications.ts) |
| notifications | `overrides.notifications.types["staff.leave_request.pending"]` | disable-replace | notifications:staff.leave_request.pending | [notifications.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/notifications.ts) |
| notifications | `overrides.notifications.types["staff.leave_request.rejected"]` | disable-replace | notifications:staff.leave_request.rejected | [notifications.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/notifications.ts) |
| notifications | `overrides.notifications.types["staff.support_ticket.created"]` | disable-replace | notifications:staff.support_ticket.created | [notifications.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/notifications.ts) |
| notifications | `overrides.notifications.types["staff.support_ticket.customer_replied"]` | disable-replace | notifications:staff.support_ticket.customer_replied | [notifications.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/notifications.ts) |
| notifications | `overrides.notifications.types["staff.timesheets.project_access.requested"]` | disable-replace | notifications:staff.timesheets.project_access.requested | [notifications.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/notifications.ts) |
| notifications | `overrides.notifications.types["staff.timesheets.time_entry.timer_running_long"]` | disable-replace | notifications:staff.timesheets.time_entry.timer_running_long | [notifications.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/notifications.ts) |
| notifications | `overrides.notifications.types["staff.timesheets.time_project.budget_threshold_reached"]` | disable-replace | notifications:staff.timesheets.time_project.budget_threshold_reached | [notifications.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/notifications.ts) |
| notifications | `overrides.notifications.types["staff.timesheets.time_report.approved"]` | disable-replace | notifications:staff.timesheets.time_report.approved | [notifications.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/notifications.ts) |
| notifications | `overrides.notifications.types["staff.timesheets.time_report.ready_for_approval"]` | disable-replace | notifications:staff.timesheets.time_report.ready_for_approval | [notifications.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/notifications.ts) |
| notifications | `overrides.notifications.types["staff.timesheets.time_task.assigned"]` | disable-replace | notifications:staff.timesheets.time_task.assigned | [notifications.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/notifications.ts) |
| notifications | `overrides.notifications.types["staff.timesheets.time_task.released"]` | disable-replace | notifications:staff.timesheets.time_task.released | [notifications.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/notifications.ts) |
| notifications | `overrides.notifications.types["staff.timesheets.timesheet.period_incomplete"]` | disable-replace | notifications:staff.timesheets.timesheet.period_incomplete | [notifications.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/notifications.ts) |

### routes

| Domain | Path / key | Supported modes | Referenced fact | Source |
|---|---|---|---|---|
| routes | `overrides.routes.pages["backend:/backend/staff/leave-requests"]` | disable-replace | backendPages:/backend/staff/leave-requests | [backend/staff/leave-requests/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/leave-requests/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/leave-requests/[id]"]` | disable-replace | backendPages:/backend/staff/leave-requests/[id] | [backend/staff/leave-requests/[id]/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/leave-requests/[id]/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/leave-requests/create"]` | disable-replace | backendPages:/backend/staff/leave-requests/create | [backend/staff/leave-requests/create/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/leave-requests/create/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/my-availability"]` | disable-replace | backendPages:/backend/staff/my-availability | [backend/staff/my-availability/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/my-availability/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/my-leave-requests"]` | disable-replace | backendPages:/backend/staff/my-leave-requests | [backend/staff/my-leave-requests/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/my-leave-requests/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/my-leave-requests/[id]"]` | disable-replace | backendPages:/backend/staff/my-leave-requests/[id] | [backend/staff/my-leave-requests/[id]/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/my-leave-requests/[id]/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/my-leave-requests/create"]` | disable-replace | backendPages:/backend/staff/my-leave-requests/create | [backend/staff/my-leave-requests/create/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/my-leave-requests/create/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/profile/create"]` | disable-replace | backendPages:/backend/staff/profile/create | [backend/staff/profile/create/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/profile/create/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/team-members"]` | disable-replace | backendPages:/backend/staff/team-members | [backend/staff/team-members/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/team-members/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/team-members/[id]"]` | disable-replace | backendPages:/backend/staff/team-members/[id] | [backend/staff/team-members/[id]/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/team-members/[id]/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/team-members/create"]` | disable-replace | backendPages:/backend/staff/team-members/create | [backend/staff/team-members/create/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/team-members/create/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/team-roles"]` | disable-replace | backendPages:/backend/staff/team-roles | [backend/staff/team-roles/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/team-roles/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/team-roles/[id]/edit"]` | disable-replace | backendPages:/backend/staff/team-roles/[id]/edit | [backend/staff/team-roles/[id]/edit/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/team-roles/[id]/edit/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/team-roles/create"]` | disable-replace | backendPages:/backend/staff/team-roles/create | [backend/staff/team-roles/create/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/team-roles/create/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/teams"]` | disable-replace | backendPages:/backend/staff/teams | [backend/staff/teams/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/teams/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/teams/[id]/edit"]` | disable-replace | backendPages:/backend/staff/teams/[id]/edit | [backend/staff/teams/[id]/edit/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/teams/[id]/edit/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/teams/create"]` | disable-replace | backendPages:/backend/staff/teams/create | [backend/staff/teams/create/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/teams/create/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/time-tracking"]` | disable-replace | backendPages:/backend/staff/time-tracking | [backend/staff/time-tracking/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/time-tracking/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/time-tracking/board"]` | disable-replace | backendPages:/backend/staff/time-tracking/board | [backend/staff/time-tracking/board/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/time-tracking/board/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/time-tracking/entries"]` | disable-replace | backendPages:/backend/staff/time-tracking/entries | [backend/staff/time-tracking/entries/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/time-tracking/entries/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/time-tracking/projects"]` | disable-replace | backendPages:/backend/staff/time-tracking/projects | [backend/staff/time-tracking/projects/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/time-tracking/projects/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/time-tracking/projects/[id]"]` | disable-replace | backendPages:/backend/staff/time-tracking/projects/[id] | [backend/staff/time-tracking/projects/[id]/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/time-tracking/projects/[id]/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/time-tracking/projects/[id]/board"]` | disable-replace | backendPages:/backend/staff/time-tracking/projects/[id]/board | [backend/staff/time-tracking/projects/[id]/board/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/time-tracking/projects/[id]/board/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/time-tracking/projects/[id]/edit"]` | disable-replace | backendPages:/backend/staff/time-tracking/projects/[id]/edit | [backend/staff/time-tracking/projects/[id]/edit/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/time-tracking/projects/[id]/edit/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/time-tracking/projects/create"]` | disable-replace | backendPages:/backend/staff/time-tracking/projects/create | [backend/staff/time-tracking/projects/create/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/time-tracking/projects/create/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/time-tracking/reports"]` | disable-replace | backendPages:/backend/staff/time-tracking/reports | [backend/staff/time-tracking/reports/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/time-tracking/reports/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/time-tracking/reports/[id]"]` | disable-replace | backendPages:/backend/staff/time-tracking/reports/[id] | [backend/staff/time-tracking/reports/[id]/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/time-tracking/reports/[id]/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/time-tracking/reports/create"]` | disable-replace | backendPages:/backend/staff/time-tracking/reports/create | [backend/staff/time-tracking/reports/create/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/time-tracking/reports/create/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/time-tracking/settings"]` | disable-replace | backendPages:/backend/staff/time-tracking/settings | [backend/staff/time-tracking/settings/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/time-tracking/settings/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/time-tracking/support"]` | disable-replace | backendPages:/backend/staff/time-tracking/support | [backend/staff/time-tracking/support/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/time-tracking/support/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/time-tracking/timesheet"]` | disable-replace | backendPages:/backend/staff/time-tracking/timesheet | [backend/staff/time-tracking/timesheet/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/time-tracking/timesheet/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/timesheets"]` | disable-replace | backendPages:/backend/staff/timesheets | [backend/staff/timesheets/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/timesheets/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/timesheets/projects"]` | disable-replace | backendPages:/backend/staff/timesheets/projects | [backend/staff/timesheets/projects/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/timesheets/projects/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/timesheets/projects/[id]"]` | disable-replace | backendPages:/backend/staff/timesheets/projects/[id] | [backend/staff/timesheets/projects/[id]/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/timesheets/projects/[id]/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/timesheets/projects/[id]/edit"]` | disable-replace | backendPages:/backend/staff/timesheets/projects/[id]/edit | [backend/staff/timesheets/projects/[id]/edit/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/timesheets/projects/[id]/edit/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/staff/timesheets/projects/create"]` | disable-replace | backendPages:/backend/staff/timesheets/projects/create | [backend/staff/timesheets/projects/create/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/backend/staff/timesheets/projects/create/page.tsx) |
| routes | `overrides.routes.pages["frontend:/[orgSlug]/portal/support"]` | disable-replace | frontendPages:/[orgSlug]/portal/support | [frontend/[orgSlug]/portal/support/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/frontend/[orgSlug]/portal/support/page.tsx) |
| routes | `overrides.routes.pages["frontend:/[orgSlug]/portal/support/[id]"]` | disable-replace | frontendPages:/[orgSlug]/portal/support/[id] | [frontend/[orgSlug]/portal/support/[id]/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/frontend/[orgSlug]/portal/support/[id]/page.tsx) |
| routes | `overrides.routes.pages["frontend:/[orgSlug]/portal/support/new"]` | disable-replace | frontendPages:/[orgSlug]/portal/support/new | [frontend/[orgSlug]/portal/support/new/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/frontend/[orgSlug]/portal/support/new/page.tsx) |
| routes | `overrides.routes.pages["frontend:/[orgSlug]/portal/time-reports"]` | disable-replace | frontendPages:/[orgSlug]/portal/time-reports | [frontend/[orgSlug]/portal/time-reports/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/frontend/[orgSlug]/portal/time-reports/page.tsx) |
| routes | `overrides.routes.pages["frontend:/[orgSlug]/portal/time-reports/[id]"]` | disable-replace | frontendPages:/[orgSlug]/portal/time-reports/[id] | [frontend/[orgSlug]/portal/time-reports/[id]/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/staff/frontend/[orgSlug]/portal/time-reports/[id]/page.tsx) |

### setup

| Domain | Path / key | Supported modes | Referenced fact | Source |
|---|---|---|---|---|
| setup | `overrides.setup.defaultCustomerRoleFeatures` | replace | ownedContracts.setup:staff:setup | [setup.ts:13](../../../../node_modules/@open-mercato/core/src/modules/staff/setup.ts#L13) |
| setup | `overrides.setup.defaultRoleFeatures` | replace | ownedContracts.setup:staff:setup | [setup.ts:13](../../../../node_modules/@open-mercato/core/src/modules/staff/setup.ts#L13) |
| setup | `overrides.setup.seedDefaults` | replace | ownedContracts.setup:staff:setup | [setup.ts:13](../../../../node_modules/@open-mercato/core/src/modules/staff/setup.ts#L13) |
| setup | `overrides.setup.seedExamples` | replace | ownedContracts.setup:staff:setup | [setup.ts:13](../../../../node_modules/@open-mercato/core/src/modules/staff/setup.ts#L13) |

### widgets

| Domain | Path / key | Supported modes | Referenced fact | Source |
|---|---|---|---|---|
| widgets | `overrides.widgets.dashboard["staff.timesheets.hoursByProject"]` | disable-replace | extensionSurfaces.contributions:dashboard:staff.timesheets.hoursByProject | [widgets/dashboard/timesheets-hours-by-project/widget.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/widgets/dashboard/timesheets-hours-by-project/widget.ts) |
| widgets | `overrides.widgets.dashboard["staff.timesheets.timeReporting"]` | disable-replace | extensionSurfaces.contributions:dashboard:staff.timesheets.timeReporting | [widgets/dashboard/timesheets-time-reporting/widget.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/widgets/dashboard/timesheets-time-reporting/widget.ts) |
| widgets | `overrides.widgets.injection["staff.injection.portal-support-tickets"]` | disable-replace | extensionSurfaces.contributions:staff.injection.portal-support-tickets@portal:dashboard:sections | [widgets/injection-table.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/widgets/injection-table.ts) |
| widgets | `overrides.widgets.injection["staff.injection.time-entries-summary-footer"]` | disable-replace | extensionSurfaces.contributions:staff.injection.time-entries-summary-footer@data-table:staff.time_entries.list:footer | [widgets/injection-table.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/widgets/injection-table.ts) |
| widgets | `overrides.widgets.injection["staff.injection.time-tracking-settings-support"]` | disable-replace | extensionSurfaces.contributions:staff.injection.time-tracking-settings-support@staff.time_tracking.settings:tabs | [widgets/injection-table.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/widgets/injection-table.ts) |
| widgets | `overrides.widgets.injection["staff.injection.timer-sidebar-indicator"]` | disable-replace | extensionSurfaces.contributions:staff.injection.timer-sidebar-indicator@backend:sidebar:nav:footer | [widgets/injection-table.ts](../../../../node_modules/@open-mercato/core/src/modules/staff/widgets/injection-table.ts) |

### workers

| Domain | Path / key | Supported modes | Referenced fact | Source |
|---|---|---|---|---|
| workers | `overrides.workers["staff:timesheets-reapply-rounding"]` | disable-replace | ownedContracts.worker:staff:timesheets-reapply-rounding | [workers/timesheets-reapply-rounding.ts:10](../../../../node_modules/@open-mercato/core/src/modules/staff/workers/timesheets-reapply-rounding.ts#L10) |

<!-- end module facts section: staff/exact-override-targets -->
