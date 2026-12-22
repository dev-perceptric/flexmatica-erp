# attachments — Exact override targets

[Back to module index](index.md)

## Exact override targets

| Domain | Path / key | Supported modes | Referenced fact | Source |
|---|---|---|---|---|
| acl | `overrides.acl.features["attachments.manage"]` | disable-replace | aclFeatures:attachments.manage | [acl.ts](../../../../node_modules/@open-mercato/core/src/modules/attachments/acl.ts) |
| acl | `overrides.acl.features["attachments.view"]` | disable-replace | aclFeatures:attachments.view | [acl.ts](../../../../node_modules/@open-mercato/core/src/modules/attachments/acl.ts) |
| ai | `overrides.ai.tools["attachments.get_document_sections"]` | disable-replace | aiTools:attachments.get_document_sections | [ai-tools.ts](../../../../node_modules/@open-mercato/core/src/modules/attachments/ai-tools.ts) |
| cli | `overrides.cli["delete"]` | disable-replace | cliCommands:delete | [cli.ts](../../../../node_modules/@open-mercato/core/src/modules/attachments/cli.ts) |
| cli | `overrides.cli["structure"]` | disable-replace | cliCommands:structure | [cli.ts](../../../../node_modules/@open-mercato/core/src/modules/attachments/cli.ts) |
| di | `overrides.di["attachmentQuotaRecoveryScheduler"]` | disable-replace | ownedContracts.di-registration:attachmentQuotaRecoveryScheduler | [di.ts:53](../../../../node_modules/@open-mercato/core/src/modules/attachments/di.ts#L53) |
| di | `overrides.di["attachmentQuotaService"]` | disable-replace | ownedContracts.di-registration:attachmentQuotaService | [di.ts:64](../../../../node_modules/@open-mercato/core/src/modules/attachments/di.ts#L64) |
| di | `overrides.di["attachmentScopedUploadService"]` | disable-replace | ownedContracts.di-registration:attachmentScopedUploadService | [di.ts:74](../../../../node_modules/@open-mercato/core/src/modules/attachments/di.ts#L74) |
| di | `overrides.di["attachmentService"]` | disable-replace | ownedContracts.di-registration:attachmentService | [di.ts:104](../../../../node_modules/@open-mercato/core/src/modules/attachments/di.ts#L104) |
| di | `overrides.di["attachmentTargetAccessService"]` | disable-replace | ownedContracts.di-registration:attachmentTargetAccessService | [di.ts:69](../../../../node_modules/@open-mercato/core/src/modules/attachments/di.ts#L69) |
| di | `overrides.di["storageDriverFactory"]` | disable-replace | ownedContracts.di-registration:storageDriverFactory | [di.ts:95](../../../../node_modules/@open-mercato/core/src/modules/attachments/di.ts#L95) |
| encryption | `overrides.encryption.maps["attachments:attachment_document_extraction"]` | disable-replace | ownedContracts.encryption:attachments:attachment_document_extraction | [encryption.ts:4](../../../../node_modules/@open-mercato/core/src/modules/attachments/encryption.ts#L4) |
| encryption | `overrides.encryption.maps["attachments:attachment_document_section"]` | disable-replace | ownedContracts.encryption:attachments:attachment_document_section | [encryption.ts:8](../../../../node_modules/@open-mercato/core/src/modules/attachments/encryption.ts#L8) |
| events | `overrides.events.subscribers["attachments:enqueue-structure-extraction"]` | disable-replace | extensionSurfaces.contributions:attachments:enqueue-structure-extraction | [subscribers/enqueue-structure-extraction.ts](../../../../node_modules/@open-mercato/core/src/modules/attachments/subscribers/enqueue-structure-extraction.ts) |
| routes | `overrides.routes.pages["backend:/backend/config/attachments"]` | disable-replace | backendPages:/backend/config/attachments | [backend/config/attachments/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/attachments/backend/config/attachments/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/storage/attachments"]` | disable-replace | backendPages:/backend/storage/attachments | [backend/storage/attachments/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/attachments/backend/storage/attachments/page.tsx) |
| routes | `overrides.routes.pages["backend:/backend/storage/attachments/[id]/sections/[anchorKey]"]` | disable-replace | backendPages:/backend/storage/attachments/[id]/sections/[anchorKey] | [backend/storage/attachments/[id]/sections/[anchorKey]/page.tsx](../../../../node_modules/@open-mercato/core/src/modules/attachments/backend/storage/attachments/[id]/sections/[anchorKey]/page.tsx) |
| setup | `overrides.setup.defaultRoleFeatures` | replace | ownedContracts.setup:attachments:setup | [setup.ts:5](../../../../node_modules/@open-mercato/core/src/modules/attachments/setup.ts#L5) |
| setup | `overrides.setup.onTenantCreated` | replace | ownedContracts.setup:attachments:setup | [setup.ts:5](../../../../node_modules/@open-mercato/core/src/modules/attachments/setup.ts#L5) |
| setup | `overrides.setup.seedDefaults` | replace | ownedContracts.setup:attachments:setup | [setup.ts:5](../../../../node_modules/@open-mercato/core/src/modules/attachments/setup.ts#L5) |
| workers | `overrides.workers["attachments:quota-recovery"]` | disable-replace | ownedContracts.worker:attachments:quota-recovery | [workers/quota-recovery.ts:7](../../../../node_modules/@open-mercato/core/src/modules/attachments/workers/quota-recovery.ts#L7) |
| workers | `overrides.workers["attachments:workers:document-structure"]` | disable-replace | ownedContracts.worker:attachments:workers:document-structure | [workers/document-structure.ts:64](../../../../node_modules/@open-mercato/core/src/modules/attachments/workers/document-structure.ts#L64) |
| workers | `overrides.workers["attachments:workers:ocr"]` | disable-replace | ownedContracts.worker:attachments:workers:ocr | [workers/ocr.ts:18](../../../../node_modules/@open-mercato/core/src/modules/attachments/workers/ocr.ts#L18) |

<!-- end module facts section: attachments/exact-override-targets -->
