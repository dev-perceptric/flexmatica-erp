import type { Role, Section } from '../types'

type Normal = 'debit' | 'credit'
type ChartType = { number: string; name: string; section: Section; normal: Normal; accounts: ChartAccount[] }
type ChartAccount = { number: string; name: string; role?: Role }

/** Marks our account groups, next to the Polish ones that Open Mercato adds to every company. */
export const JURISDICTION = 'GENERAL'

/** Where tax on purchases goes when it can't be claimed back, like sales tax in the United States. */
export const LOST_TAX = '6950'

export const GROUPS: Array<{ section: Section; name: string }> = [
  { section: 'asset', name: 'Assets' },
  { section: 'liability', name: 'Liabilities' },
  { section: 'equity', name: 'Equity' },
  { section: 'income', name: 'Revenue' },
  { section: 'costOfSales', name: 'Cost of goods sold' },
  { section: 'expense', name: 'Expenses' },
]

/**
 * The accounts a company starts with. The names are in English here and in the language of the person who turns
 * accounting on in the books. The first digit of a number tells the kind of account.
 */
export const CHART: ChartType[] = [
  { number: '100', name: 'Cash and cash equivalents', section: 'asset', normal: 'debit', accounts: [{ number: '1000', name: 'Bank account', role: 'bank' }, { number: '1010', name: 'Cash' }] },
  { number: '110', name: 'Accounts receivable', section: 'asset', normal: 'debit', accounts: [{ number: '1100', name: 'Accounts receivable', role: 'receivable' }] },
  { number: '120', name: 'Inventory', section: 'asset', normal: 'debit', accounts: [{ number: '1200', name: 'Inventory', role: 'inventory' }] },
  {
    number: '130', name: 'Other current assets', section: 'asset', normal: 'debit',
    accounts: [{ number: '1300', name: 'Input tax', role: 'purchaseTax' }, { number: '1310', name: 'Prepaid expenses' }],
  },
  { number: '150', name: 'Fixed assets', section: 'asset', normal: 'debit', accounts: [{ number: '1500', name: 'Property and equipment' }] },
  { number: '159', name: 'Accumulated depreciation', section: 'asset', normal: 'credit', accounts: [{ number: '1590', name: 'Accumulated depreciation' }] },
  { number: '200', name: 'Accounts payable', section: 'liability', normal: 'credit', accounts: [{ number: '2000', name: 'Accounts payable', role: 'payable' }] },
  {
    number: '210', name: 'Other current liabilities', section: 'liability', normal: 'credit',
    accounts: [{ number: '2100', name: 'Goods received not invoiced', role: 'goodsReceived' }, { number: '2110', name: 'Accrued wages' }, { number: '2120', name: 'Customer deposits' }],
  },
  { number: '220', name: 'Taxes payable', section: 'liability', normal: 'credit', accounts: [{ number: '2200', name: 'Sales tax payable', role: 'salesTax' }, { number: '2210', name: 'Income tax payable' }] },
  { number: '250', name: 'Long-term liabilities', section: 'liability', normal: 'credit', accounts: [{ number: '2500', name: 'Long-term loans' }] },
  {
    number: '300', name: 'Equity', section: 'equity', normal: 'credit',
    accounts: [{ number: '3000', name: 'Contributed capital' }, { number: '3010', name: 'Owner withdrawals' }, { number: '3900', name: 'Opening balance equity', role: 'openingBalances' }],
  },
  {
    number: '400', name: 'Revenue', section: 'income', normal: 'credit',
    accounts: [{ number: '4000', name: 'Sales revenue', role: 'sales' }, { number: '4010', name: 'Shipping income', role: 'shippingIncome' }, { number: '4090', name: 'Sales returns and allowances', role: 'salesCredits' }],
  },
  { number: '490', name: 'Other income', section: 'income', normal: 'credit', accounts: [{ number: '4900', name: 'Interest and other income' }] },
  {
    number: '500', name: 'Cost of goods sold', section: 'costOfSales', normal: 'debit',
    accounts: [{ number: '5000', name: 'Cost of goods sold', role: 'costOfGoods' }, { number: '5010', name: 'Purchase price variance', role: 'purchaseDifferences' }, { number: '5020', name: 'Inventory adjustments', role: 'stockAdjustments' }],
  },
  {
    number: '600', name: 'Operating expenses', section: 'expense', normal: 'debit',
    accounts: [
      { number: '6000', name: 'Wages and salaries' }, { number: '6010', name: 'Rent and utilities' }, { number: '6020', name: 'Freight and delivery' }, { number: '6030', name: 'Advertising and marketing' },
      { number: '6040', name: 'Office supplies and software' }, { number: '6050', name: 'Professional fees' }, { number: '6060', name: 'Travel' }, { number: '6070', name: 'Insurance' },
      { number: '6080', name: 'Repairs and maintenance' }, { number: '6090', name: 'Uncategorized expenses', role: 'expenses' },
    ],
  },
  {
    number: '690', name: 'Other expenses', section: 'expense', normal: 'debit',
    accounts: [
      { number: '6900', name: 'Bank and merchant fees' }, { number: '6910', name: 'Interest expense' }, { number: '6920', name: 'Foreign exchange gains and losses', role: 'exchangeDifferences' },
      { number: '6930', name: 'Depreciation expense' }, { number: '6940', name: 'Income tax expense' }, { number: '6950', name: 'Non-recoverable input tax' },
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
