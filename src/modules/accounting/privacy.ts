import type { PrivacyModuleDeclaration } from '@open-mercato/shared/modules/privacy'

export const privacy: PrivacyModuleDeclaration = {
  dataClasses: [],
  exemptTables: {
    accounting_settings: {
      reason: 'When the books start and which accounts are used, with the user id of who turned them on. Settings only.',
    },
    accounting_postings: {
      reason: 'Which journal entry belongs to which document. No personal data.',
    },
    accounting_bill_line_accounts: {
      reason: 'The expense account of a bill line. No personal data.',
    },
    accounting_bank_lines: {
      reason: 'Bank statement lines, encrypted. Bookkeeping records, kept as long as the law asks for.',
    },
    accounting_bank_matches: {
      reason: 'Which bank line belongs to which journal line, with the user id of who matched them. Bookkeeping records.',
    },
  },
}

export default privacy
