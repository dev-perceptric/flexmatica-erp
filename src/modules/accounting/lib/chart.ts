import type { Role, Section } from '../types'

type Normal = 'debit' | 'credit'
type ChartType = { number: string; name: string; section: Section; normal: Normal; accounts: ChartAccount[] }
type ChartAccount = { number: string; name: string; role?: Role }

/** Marks our account groups, next to the Polish ones that Open Mercato adds to every company. */
export const JURISDICTION = 'GENERAL'

/** Where tax on purchases goes when it can't be claimed back, like sales tax in the United States. */
export const LOST_TAX = '6950'

export const GROUPS: Array<{ section: Section; name: string }> = [
  { section: 'asset', name: 'What you own' },
  { section: 'liability', name: 'What you owe' },
  { section: 'equity', name: 'Owner’s share' },
  { section: 'income', name: 'Income' },
  { section: 'costOfSales', name: 'Cost of sales' },
  { section: 'expense', name: 'Expenses' },
]

/**
 * The accounts a company starts with. The names are in English here and in the language of the person who turns
 * accounting on in the books. The first digit of a number tells the kind of account.
 */
export const CHART: ChartType[] = [
  { number: '100', name: 'Bank and cash', section: 'asset', normal: 'debit', accounts: [{ number: '1000', name: 'Bank account', role: 'bank' }, { number: '1010', name: 'Cash' }] },
  { number: '110', name: 'Money customers owe', section: 'asset', normal: 'debit', accounts: [{ number: '1100', name: 'Money customers owe', role: 'receivable' }] },
  { number: '120', name: 'Stock', section: 'asset', normal: 'debit', accounts: [{ number: '1200', name: 'Stock', role: 'inventory' }] },
  {
    number: '130', name: 'Other short-term assets', section: 'asset', normal: 'debit',
    accounts: [{ number: '1300', name: 'Tax on purchases', role: 'purchaseTax' }, { number: '1310', name: 'Paid in advance' }],
  },
  { number: '150', name: 'Equipment and other long-term assets', section: 'asset', normal: 'debit', accounts: [{ number: '1500', name: 'Equipment' }] },
  { number: '159', name: 'Value lost over time', section: 'asset', normal: 'credit', accounts: [{ number: '1590', name: 'Depreciation of equipment so far' }] },
  { number: '200', name: 'Money owed to suppliers', section: 'liability', normal: 'credit', accounts: [{ number: '2000', name: 'Money owed to suppliers', role: 'payable' }] },
  {
    number: '210', name: 'Other short-term debts', section: 'liability', normal: 'credit',
    accounts: [{ number: '2100', name: 'Goods received, not billed yet', role: 'goodsReceived' }, { number: '2110', name: 'Wages to pay' }, { number: '2120', name: 'Paid by customers in advance' }],
  },
  { number: '220', name: 'Taxes to pay', section: 'liability', normal: 'credit', accounts: [{ number: '2200', name: 'Sales tax', role: 'salesTax' }, { number: '2210', name: 'Income tax to pay' }] },
  { number: '250', name: 'Long-term debts', section: 'liability', normal: 'credit', accounts: [{ number: '2500', name: 'Loans' }] },
  {
    number: '300', name: 'Owner’s share', section: 'equity', normal: 'credit',
    accounts: [{ number: '3000', name: 'Money put in by the owners' }, { number: '3010', name: 'Money taken out by the owners' }, { number: '3900', name: 'Opening balances', role: 'openingBalances' }],
  },
  {
    number: '400', name: 'Sales', section: 'income', normal: 'credit',
    accounts: [{ number: '4000', name: 'Sales', role: 'sales' }, { number: '4010', name: 'Shipping charged to customers', role: 'shippingIncome' }, { number: '4090', name: 'Returns and credits', role: 'salesCredits' }],
  },
  { number: '490', name: 'Other income', section: 'income', normal: 'credit', accounts: [{ number: '4900', name: 'Interest and other income' }] },
  {
    number: '500', name: 'Cost of sales', section: 'costOfSales', normal: 'debit',
    accounts: [{ number: '5000', name: 'Cost of goods sold', role: 'costOfGoods' }, { number: '5010', name: 'Purchase price differences', role: 'purchaseDifferences' }, { number: '5020', name: 'Stock adjustments', role: 'stockAdjustments' }],
  },
  {
    number: '600', name: 'Running costs', section: 'expense', normal: 'debit',
    accounts: [
      { number: '6000', name: 'Wages' }, { number: '6010', name: 'Rent and utilities' }, { number: '6020', name: 'Shipping and delivery' }, { number: '6030', name: 'Marketing' },
      { number: '6040', name: 'Office and software' }, { number: '6050', name: 'Accountants and lawyers' }, { number: '6060', name: 'Travel' }, { number: '6070', name: 'Insurance' },
      { number: '6080', name: 'Repairs' }, { number: '6090', name: 'Costs to sort out', role: 'expenses' },
    ],
  },
  {
    number: '690', name: 'Bank, tax and depreciation', section: 'expense', normal: 'debit',
    accounts: [
      { number: '6900', name: 'Bank and card fees' }, { number: '6910', name: 'Interest on loans' }, { number: '6920', name: 'Exchange differences', role: 'exchangeDifferences' },
      { number: '6930', name: 'Depreciation' }, { number: '6940', name: 'Income tax' }, { number: '6950', name: 'Tax on purchases you can’t claim back' },
    ],
  },
]

export const groupTextKey = (section: Section): string => `accounting.chart.groups.${section}`
export const typeTextKey = (number: string): string => `accounting.chart.types.${number}`
export const accountTextKey = (number: string): string => `accounting.chart.accounts.${number}`

/** The kind of account each role needs. Tax on purchases can also be a cost. */
export const sectionsOf = (role: Role): Section[] => {
  const usual = CHART.find((type) => type.accounts.some((account) => account.role === role))?.section ?? 'asset'
  return role === 'purchaseTax' ? [usual, 'expense'] : role === 'expenses' ? [usual, 'costOfSales'] : [usual]
}
