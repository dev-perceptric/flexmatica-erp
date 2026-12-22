# channel_smtp — Exact override targets

[Back to module index](index.md)

## Exact override targets

| Domain | Path / key | Supported modes | Referenced fact | Source |
|---|---|---|---|---|
| acl | `overrides.acl.features["channel_smtp.configure"]` | disable-replace | aclFeatures:channel_smtp.configure | [acl.ts](../../../../node_modules/@open-mercato/channel-smtp/src/modules/channel_smtp/acl.ts) |
| acl | `overrides.acl.features["channel_smtp.view"]` | disable-replace | aclFeatures:channel_smtp.view | [acl.ts](../../../../node_modules/@open-mercato/channel-smtp/src/modules/channel_smtp/acl.ts) |
| di | `overrides.di["channelSmtpAdapter"]` | disable-replace | ownedContracts.di-registration:channelSmtpAdapter | [di.ts:17](../../../../node_modules/@open-mercato/channel-smtp/src/modules/channel_smtp/di.ts#L17) |
| di | `overrides.di["channelSmtpHealthCheck"]` | disable-replace | ownedContracts.di-registration:channelSmtpHealthCheck | [di.ts:18](../../../../node_modules/@open-mercato/channel-smtp/src/modules/channel_smtp/di.ts#L18) |
| setup | `overrides.setup.defaultRoleFeatures` | replace | ownedContracts.setup:channel_smtp:setup | [setup.ts:18](../../../../node_modules/@open-mercato/channel-smtp/src/modules/channel_smtp/setup.ts#L18) |
| setup | `overrides.setup.seedDefaults` | replace | ownedContracts.setup:channel_smtp:setup | [setup.ts:18](../../../../node_modules/@open-mercato/channel-smtp/src/modules/channel_smtp/setup.ts#L18) |

<!-- end module facts section: channel_smtp/exact-override-targets -->
