import type { PrivacyModuleDeclaration } from '@open-mercato/shared/modules/privacy'

export const privacy: PrivacyModuleDeclaration = {
  dataClasses: [],
  exemptTables: {
    stock_return_checks: {
      reason: 'What happened to returned goods, with the user id of who checked them. Kept as part of the stock history.',
    },
  },
}

export default privacy
