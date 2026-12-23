import type { PrivacyModuleDeclaration } from '@open-mercato/shared/modules/privacy'

export const privacy: PrivacyModuleDeclaration = {
  dataClasses: [],
  exemptTables: {
    purchasing_suppliers: {
      reason: 'Contact details of a business. A supplier can be a sole trader, so staff change or delete these by hand on request.',
    },
    purchasing_orders: {
      reason: 'Business documents with a copy of the supplier details as they were sent. Kept as long as the law asks for business records.',
    },
    purchasing_order_lines: {
      reason: 'Products, quantities and prices. No personal data.',
    },
    purchasing_receipts: {
      reason: 'Deliveries, with the user id of who received them. Kept as part of the stock history.',
    },
    purchasing_receipt_lines: {
      reason: 'Products and quantities that came in. No personal data.',
    },
    purchasing_bills: {
      reason: 'Bookkeeping documents. Kept as long as the law asks for.',
    },
    purchasing_bill_lines: {
      reason: 'Amounts of a bill. No personal data.',
    },
    purchasing_payments: {
      reason: 'Payments to suppliers. Bookkeeping records, kept as long as the law asks for.',
    },
    purchasing_cost_entries: {
      reason: 'What goods cost. No personal data.',
    },
    purchasing_counters: {
      reason: 'The next document number. No personal data.',
    },
  },
}

export default privacy
