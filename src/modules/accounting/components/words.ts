import type { TranslateFn } from '@open-mercato/shared/lib/i18n/context'
import type { PostingKind, Problem, Role, Section } from '../types'

export const sectionName = (t: TranslateFn, section: Section): string => ({
  asset: t('accounting.sections.asset', 'What you own'),
  liability: t('accounting.sections.liability', 'What you owe'),
  equity: t('accounting.sections.equity', 'Owner’s share'),
  income: t('accounting.sections.income', 'Income'),
  costOfSales: t('accounting.sections.costOfSales', 'Cost of sales'),
  expense: t('accounting.sections.expense', 'Expenses'),
}[section])

export const kindName = (t: TranslateFn, kind: PostingKind | null): string => (kind ? {
  invoice: t('accounting.kinds.invoice', 'Invoice'),
  credit_note: t('accounting.kinds.credit_note', 'Credit note'),
  payment_in: t('accounting.kinds.payment_in', 'Customer payment'),
  refund: t('accounting.kinds.refund', 'Refund'),
  receipt: t('accounting.kinds.receipt', 'Goods received'),
  bill: t('accounting.kinds.bill', 'Supplier bill'),
  payment_out: t('accounting.kinds.payment_out', 'Supplier payment'),
  shipment: t('accounting.kinds.shipment', 'Goods sent'),
  return: t('accounting.kinds.return', 'Goods returned'),
  stock: t('accounting.kinds.stock', 'Stock change'),
  cost_change: t('accounting.kinds.cost_change', 'New product cost'),
  purchase_difference: t('accounting.kinds.purchase_difference', 'Purchase price difference'),
  customer_exchange: t('accounting.kinds.customer_exchange', 'Exchange difference, customer'),
  supplier_exchange: t('accounting.kinds.supplier_exchange', 'Exchange difference, supplier'),
}[kind] : t('accounting.kinds.manual', 'Added by hand'))

/** What an entry is about: the document for automatic ones, and the text someone typed for the others. */
export const aboutEntry = (t: TranslateFn, { kind, documentNumber, description }: { kind: PostingKind | null; documentNumber: string | null; description: string }): string =>
  (kind ? [kindName(t, kind), documentNumber].filter(Boolean).join(' ') : description)

export const problemText = (t: TranslateFn, { code, values }: Pick<Problem, 'code' | 'values'>): string => {
  switch (code) {
    case 'no_currency': return t('accounting.problems.no_currency', 'Add {currency} to your currencies, so this can be converted.', values)
    case 'no_rate': return t('accounting.problems.no_rate', 'There is no exchange rate for {currency} yet.', values)
    case 'no_bank': return t('accounting.problems.no_bank', 'No bank account can take {currency}. Add one under Accounts.', values)
    case 'no_cost': return t('accounting.problems.no_cost', 'These products have no cost yet: {products}.', values)
    default: return t('accounting.problems.failed', 'Something went wrong while adding this. We will try again.')
  }
}
/** Where a problem can be fixed. */
export const problemFix = (t: TranslateFn, code: string): { href: string; label: string } | null => {
  switch (code) {
    case 'no_currency': return { href: '/backend/currencies', label: t('accounting.problems.openCurrencies', 'Open currencies') }
    case 'no_rate': return { href: '/backend/exchange-rates', label: t('accounting.problems.openRates', 'Open exchange rates') }
    case 'no_bank': return { href: '/backend/accounting/accounts', label: t('accounting.problems.openAccounts', 'Open accounts') }
    case 'no_cost': return { href: '/backend/product-costs', label: t('accounting.problems.openCosts', 'Add costs') }
    default: return null
  }
}

export const roleText = (t: TranslateFn, role: Role): { label: string; hint: string } => ({
  bank: { label: t('accounting.roles.bank', 'Payments'), hint: t('accounting.roles.bankHint', 'Where money comes in and goes out, unless a payment method has its own account.') },
  receivable: { label: t('accounting.roles.receivable', 'Money customers owe'), hint: t('accounting.roles.receivableHint', 'Goes up with invoices and down with payments.') },
  inventory: { label: t('accounting.roles.inventory', 'Stock'), hint: t('accounting.roles.inventoryHint', 'What the products on your shelves cost you.') },
  purchaseTax: { label: t('accounting.roles.purchaseTax', 'Tax on purchases'), hint: t('accounting.roles.purchaseTaxHint', 'Choose a cost account if you can’t claim this tax back.') },
  payable: { label: t('accounting.roles.payable', 'Money you owe suppliers'), hint: t('accounting.roles.payableHint', 'Goes up with bills and down with payments.') },
  goodsReceived: { label: t('accounting.roles.goodsReceived', 'Goods received, not billed yet'), hint: t('accounting.roles.goodsReceivedHint', 'Holds the cost of a delivery until its bill arrives.') },
  salesTax: { label: t('accounting.roles.salesTax', 'Tax on sales'), hint: t('accounting.roles.salesTaxHint', 'What you collect from customers and pay to the tax office.') },
  openingBalances: { label: t('accounting.roles.openingBalances', 'Opening balances'), hint: t('accounting.roles.openingBalancesHint', 'The other side of what you had when the books started, and of stock you add by hand.') },
  sales: { label: t('accounting.roles.sales', 'Sales'), hint: t('accounting.roles.salesHint', 'What you sell, before tax.') },
  shippingIncome: { label: t('accounting.roles.shippingIncome', 'Shipping charged to customers'), hint: t('accounting.roles.shippingIncomeHint', 'The delivery cost on your invoices.') },
  salesCredits: { label: t('accounting.roles.salesCredits', 'Returns and credits'), hint: t('accounting.roles.salesCreditsHint', 'What credit notes take off your sales.') },
  costOfGoods: { label: t('accounting.roles.costOfGoods', 'Cost of goods sold'), hint: t('accounting.roles.costOfGoodsHint', 'What the products you shipped cost you.') },
  stockAdjustments: { label: t('accounting.roles.stockAdjustments', 'Stock adjustments'), hint: t('accounting.roles.stockAdjustmentsHint', 'Lost, found or counted products, and new costs you set.') },
  purchaseDifferences: { label: t('accounting.roles.purchaseDifferences', 'Purchase price differences'), hint: t('accounting.roles.purchaseDifferencesHint', 'When a bill is higher or lower than the order.') },
  expenses: { label: t('accounting.roles.expenses', 'Costs to sort out'), hint: t('accounting.roles.expensesHint', 'Bills for anything that isn’t stock, until you choose an account.') },
  exchangeDifferences: { label: t('accounting.roles.exchangeDifferences', 'Exchange differences'), hint: t('accounting.roles.exchangeDifferencesHint', 'When a rate changed between an invoice and its payment.') },
}[role])
