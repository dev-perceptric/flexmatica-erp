# entities — UMES contributions

[Back to module index](index.md)

## UMES contributions

| ID | Kind | Target | Phase / operations | Contract | Resolution | Source |
|---|---|---|---|---|---|---|
| entities:seed-organization-encryption-maps | subscriber | directory.organization.created | before-or-after | event=directory.organization.created; persistent=false; subscriberId=entities:seed-organization-encryption-maps; sync=true | fact-ref | [subscribers/seed-organization-encryption-maps.ts](../../../../node_modules/@open-mercato/core/src/modules/entities/subscribers/seed-organization-encryption-maps.ts) |
| entities:seed-organization-encryption-maps-retry | subscriber | directory.organization.created | async-delivery | event=directory.organization.created; persistent=true; subscriberId=entities:seed-organization-encryption-maps-retry; sync=false | fact-ref | [subscribers/seed-organization-encryption-maps-retry.ts](../../../../node_modules/@open-mercato/core/src/modules/entities/subscribers/seed-organization-encryption-maps-retry.ts) |
| entities:seed-tenant-encryption-maps | subscriber | directory.tenant.created | before-or-after | event=directory.tenant.created; persistent=false; subscriberId=entities:seed-tenant-encryption-maps; sync=true | fact-ref | [subscribers/seed-tenant-encryption-maps.ts](../../../../node_modules/@open-mercato/core/src/modules/entities/subscribers/seed-tenant-encryption-maps.ts) |
| entities:seed-tenant-encryption-maps-retry | subscriber | directory.tenant.created | async-delivery | event=directory.tenant.created; persistent=true; subscriberId=entities:seed-tenant-encryption-maps-retry; sync=false | fact-ref | [subscribers/seed-tenant-encryption-maps-retry.ts](../../../../node_modules/@open-mercato/core/src/modules/entities/subscribers/seed-tenant-encryption-maps-retry.ts) |

<!-- end module facts section: entities/umes-contributions -->
