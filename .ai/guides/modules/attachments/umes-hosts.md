# attachments — UMES hosts

[Back to module index](index.md)

## UMES hosts

| ID / pattern | Family | Supports | Context | Stability | Source |
|---|---|---|---|---|---|
| attachments:attachment | entity | response-enricher, query-enricher, mutation-guard, entity-extension | tenant-and-organization | STABLE | entities:attachments:attachment |
| attachments:attachment_document_extraction | entity | response-enricher, query-enricher, mutation-guard, entity-extension | tenant-and-organization | STABLE | entities:attachments:attachment_document_extraction |
| attachments:attachment_document_section | entity | response-enricher, query-enricher, mutation-guard, entity-extension | tenant-and-organization | STABLE | entities:attachments:attachment_document_section |
| attachments:attachment_partition | entity | response-enricher, query-enricher, mutation-guard, entity-extension | tenant-and-organization | STABLE | entities:attachments:attachment_partition |
| attachments:attachment_quota_reservation | entity | response-enricher, query-enricher, mutation-guard, entity-extension | tenant-and-organization | STABLE | entities:attachments:attachment_quota_reservation |
| attachments.attachment.created | event | async-subscriber, sync-subscriber | tenant-organization-and-audience | STABLE | events:attachments.attachment.created |
| attachments.attachment.deleted | event | async-subscriber, sync-subscriber | tenant-organization-and-audience | STABLE | events:attachments.attachment.deleted |
| attachments.attachment.updated | event | async-subscriber, sync-subscriber | tenant-organization-and-audience | STABLE | events:attachments.attachment.updated |
| attachments.attachment_document_section.queried | query-lifecycle | sync-subscriber | tenant-and-organization-reapplied-after-result | STABLE | searchEntities:attachments:attachment_document_section |
| attachments.attachment_document_section.querying | query-lifecycle | sync-subscriber | tenant-and-organization-reapplied-after-result | STABLE | searchEntities:attachments:attachment_document_section |

<!-- end module facts section: attachments/umes-hosts -->
