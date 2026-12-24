import type { TranslateFn } from '@open-mercato/shared/lib/i18n/context'
import type { PostingKind, Problem, Role, Section } from '../types'

export const sectionName = (t: TranslateFn, section: Section): string => ({
  asset: t('accounting.sections.asset', 'Assets'),
  liability: t('accounting.sections.liability', 'Liabilities'),
  equity: t('accounting.sections.equity', 'Equity'),
  income: t('accounting.sections.income', 'Revenue'),
  costOfSales: t('accounting.sections.costOfSales', 'Cost of goods sold'),
  expense: t('accounting.sections.expense', 'Expenses'),
}[section])

export const kindName = (t: TranslateFn, kind: PostingKind | null): string => (kind ? {
  invoice: t('accounting.kinds.invoice', 'Invoice'),
  credit_note: t('accounting.kinds.credit_note', 'Credit note'),
  payment_in: t('accounting.kinds.payment_in', 'Customer payment'),
  refund: t('accounting.kinds.refund', 'Refund'),
  receipt: t('accounting.kinds.receipt', 'Goods receipt'),
  bill: t('accounting.kinds.bill', 'Supplier bill'),
  payment_out: t('accounting.kinds.payment_out', 'Supplier payment'),
  shipment: t('accounting.kinds.shipment', 'Shipment'),
  return: t('accounting.kinds.return', 'Customer return'),
  stock: t('accounting.kinds.stock', 'Inventory adjustment'),
  cost_change: t('accounting.kinds.cost_change', 'Inventory revaluation'),
  purchase_difference: t('accounting.kinds.purchase_difference', 'Purchase price variance'),
  customer_exchange: t('accounting.kinds.customer_exchange', 'Exchange difference on receivables'),
  supplier_exchange: t('accounting.kinds.supplier_exchange', 'Exchange difference on payables'),
}[kind] : t('accounting.kinds.manual', 'Manual entry'))

/** What an entry is about: the document for automatic ones, and the text someone typed for the others. */
export const aboutEntry = (t: TranslateFn, { kind, documentNumber, description }: { kind: PostingKind | null; documentNumber: string | null; description: string }): string =>
  (kind ? [kindName(t, kind), documentNumber].filter(Boolean).join(' ') : description)

export const problemText = (t: TranslateFn, { code, values }: Pick<Problem, 'code' | 'values'>): string => {
  switch (code) {
    case 'no_currency': return t('accounting.problems.no_currency', 'Add {currency} to your currencies, so this can be converted.', values)
    case 'no_rate': return t('accounting.problems.no_rate', 'There is no exchange rate for {currency} yet.', values)
    case 'no_bank': return t('accounting.problems.no_bank', 'There is no bank account in {currency}. Add one in the chart of accounts.', values)
    case 'no_cost': return t('accounting.problems.no_cost', 'These products have no unit cost: {products}.', values)
    default: return t('accounting.problems.failed', 'This document could not be posted. We will try again.')
  }
}
/** Where a problem can be fixed. */
export const problemFix = (t: TranslateFn, code: string): { href: string; label: string } | null => {
  switch (code) {
    case 'no_currency': return { href: '/backend/currencies', label: t('accounting.problems.openCurrencies', 'Open currencies') }
    case 'no_rate': return { href: '/backend/exchange-rates', label: t('accounting.problems.openRates', 'Open exchange rates') }
    case 'no_bank': return { href: '/backend/accounting/accounts', label: t('accounting.problems.openAccounts', 'Open chart of accounts') }
    case 'no_cost': return { href: '/backend/product-costs', label: t('accounting.problems.openCosts', 'Add costs') }
    default: return null
  }
}

export const roleText = (t: TranslateFn, role: Role): { label: string; hint: string } => ({
  bank: { label: t('accounting.roles.bank', 'Default bank account'), hint: t('accounting.roles.bankHint', 'Used for payments, unless the payment method has its own account.') },
  receivable: { label: t('accounting.roles.receivable', 'Accounts receivable'), hint: t('accounting.roles.receivableHint', 'Increases with invoices, decreases with customer payments.') },
  inventory: { label: t('accounting.roles.inventory', 'Inventory'), hint: t('accounting.roles.inventoryHint', 'The cost of products on hand.') },
  purchaseTax: { label: t('accounting.roles.purchaseTax', 'Input tax'), hint: t('accounting.roles.purchaseTaxHint', 'Choose an expense account if input tax is not recoverable.') },
  payable: { label: t('accounting.roles.payable', 'Accounts payable'), hint: t('accounting.roles.payableHint', 'Increases with supplier bills, decreases with payments.') },
  goodsReceived: { label: t('accounting.roles.goodsReceived', 'Goods received not invoiced'), hint: t('accounting.roles.goodsReceivedHint', 'Clearing account for goods receipts until the supplier bill is recorded.') },
  salesTax: { label: t('accounting.roles.salesTax', 'Output tax'), hint: t('accounting.roles.salesTaxHint', 'Tax collected from customers and payable to the tax authority.') },
  openingBalances: { label: t('accounting.roles.openingBalances', 'Opening balance equity'), hint: t('accounting.roles.openingBalancesHint', 'Offset for opening balances and for inventory added manually.') },
  sales: { label: t('accounting.roles.sales', 'Sales revenue'), hint: t('accounting.roles.salesHint', 'Invoiced revenue, excluding tax.') },
  shippingIncome: { label: t('accounting.roles.shippingIncome', 'Shipping income'), hint: t('accounting.roles.shippingIncomeHint', 'Shipping charges on customer invoices.') },
  salesCredits: { label: t('accounting.roles.salesCredits', 'Sales returns and allowances'), hint: t('accounting.roles.salesCreditsHint', 'Reductions of revenue from credit notes.') },
  costOfGoods: { label: t('accounting.roles.costOfGoods', 'Cost of goods sold'), hint: t('accounting.roles.costOfGoodsHint', 'The inventory cost of shipped products.') },
  stockAdjustments: { label: t('accounting.roles.stockAdjustments', 'Inventory adjustments'), hint: t('accounting.roles.stockAdjustmentsHint', 'Shrinkage, count differences and cost revaluations.') },
  purchaseDifferences: { label: t('accounting.roles.purchaseDifferences', 'Purchase price variance'), hint: t('accounting.roles.purchaseDifferencesHint', 'When the billed price differs from the purchase order.') },
  expenses: { label: t('accounting.roles.expenses', 'Uncategorized expenses'), hint: t('accounting.roles.expensesHint', 'Non-inventory bill lines, until an expense account is assigned.') },
  exchangeDifferences: { label: t('accounting.roles.exchangeDifferences', 'Foreign exchange gains and losses'), hint: t('accounting.roles.exchangeDifferencesHint', 'When the exchange rate changes between invoice and payment.') },
}[role])
