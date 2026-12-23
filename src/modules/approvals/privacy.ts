import type { PrivacyModuleDeclaration } from '@open-mercato/shared/modules/privacy'

export const privacy: PrivacyModuleDeclaration = {
  dataClasses: [],
  exemptTables: {
    approval_requests: {
      reason: 'Who asked, who decided and when, by user id. Kept as the record of a business decision.',
    },
    approval_rules: {
      reason: 'Limits and the roles that may approve. Settings only, no personal data.',
    },
  },
}

export default privacy
