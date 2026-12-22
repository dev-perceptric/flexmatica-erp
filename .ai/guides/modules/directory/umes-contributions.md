# directory — UMES contributions

[Back to module index](index.md)

## UMES contributions

| ID | Kind | Target | Phase / operations | Contract | Resolution | Source |
|---|---|---|---|---|---|---|
| directory:invalidate-org-scope-cache | subscriber | directory.organization.* | before-or-after | event=directory.organization.*; persistent=false; subscriberId=directory:invalidate-org-scope-cache; sync=true | pattern | [subscribers/invalidateOrgScopeCache.ts](../../../../node_modules/@open-mercato/core/src/modules/directory/subscribers/invalidateOrgScopeCache.ts) |
| directory:seed-organization-defaults | subscriber | directory.organization.created | async-delivery | event=directory.organization.created; persistent=true; subscriberId=directory:seed-organization-defaults; sync=false | fact-ref | [subscribers/seedOrganizationDefaults.ts](../../../../node_modules/@open-mercato/core/src/modules/directory/subscribers/seedOrganizationDefaults.ts) |

<!-- end module facts section: directory/umes-contributions -->
