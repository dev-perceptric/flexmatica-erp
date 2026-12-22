# customer_accounts — Incoming installed contributions

[Back to module index](index.md)

## Incoming installed contributions

| Contributor | Kind | Target | Resolution | Activation | Contribution · Source |
|---|---|---|---|---|---|
| ecommerce | subscriber | event:customer_accounts.user.deleted @customer_accounts | capability-only | — | ecommerce:customer-user-deleted-cache-invalidation · [node_modules/@open-mercato/core/src/modules/ecommerce/subscribers/customer-user-deleted-cache-invalidation.ts](../../../../node_modules/@open-mercato/core/src/modules/ecommerce/subscribers/customer-user-deleted-cache-invalidation.ts) |
| ecommerce | subscriber | event:customer_accounts.user.updated @customer_accounts | capability-only | — | ecommerce:customer-user-updated-cache-invalidation · [node_modules/@open-mercato/core/src/modules/ecommerce/subscribers/customer-user-updated-cache-invalidation.ts](../../../../node_modules/@open-mercato/core/src/modules/ecommerce/subscribers/customer-user-updated-cache-invalidation.ts) |
| ecommerce | subscriber | event:customer_accounts.domain_mapping.replaced @customer_accounts | capability-only | — | ecommerce:domain-binding-rebind · [node_modules/@open-mercato/core/src/modules/ecommerce/subscribers/domain-binding-rebind.ts](../../../../node_modules/@open-mercato/core/src/modules/ecommerce/subscribers/domain-binding-rebind.ts) |

<!-- end module facts section: customer_accounts/incoming-installed-contributions -->
