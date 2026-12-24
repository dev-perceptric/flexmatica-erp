import type { z } from 'zod'
import { deleteAccount, saveAccount } from '../lib/accounts'
import { changeLine, clearLines, importLines } from '../lib/bank'
import { saveBillAccounts } from '../lib/billAccounts'
import { postManual, reverseManual } from '../lib/entries'
import { lockUpTo, unlockFrom } from '../lib/months'
import { refreshBooks } from '../lib/post'
import { saveSettings } from '../lib/settings'
import { startBooks } from '../lib/start'
import {
  accountCreateSchema, accountUpdateSchema, bankLineSchema, billAccountsSchema, clearSchema, entrySchema, idSchema, importSchema, monthsSchema, reverseSchema, settingsSchema, startSchema,
  type AccountCreateInput, type AccountUpdateInput, type BankLineInput, type BillAccountsInput, type EntryInput, type ImportInput, type SettingsInput, type StartInput,
} from '../data/validators'
import { defineAction } from './action'

defineAction<StartInput>({
  id: 'accounting.start',
  label: { key: 'accounting.audit.start', fallback: 'Activate accounting' },
  resourceKind: 'accounting.settings',
  schema: startSchema,
  run: startBooks,
})

defineAction<AccountCreateInput>({
  id: 'accounting.accounts.create',
  label: { key: 'accounting.audit.accountCreate', fallback: 'Create account' },
  resourceKind: 'accounting.account',
  schema: accountCreateSchema,
  run: (input, work) => saveAccount(work, input),
})

defineAction<AccountUpdateInput>({
  id: 'accounting.accounts.update',
  label: { key: 'accounting.audit.accountUpdate', fallback: 'Update account' },
  resourceKind: 'accounting.account',
  schema: accountUpdateSchema,
  run: (input, work) => saveAccount(work, input),
})

defineAction<{ id: string }>({
  id: 'accounting.accounts.delete',
  label: { key: 'accounting.audit.accountDelete', fallback: 'Delete account' },
  resourceKind: 'accounting.account',
  schema: idSchema,
  run: ({ id }, work) => deleteAccount(work, id),
})

defineAction<EntryInput>({
  id: 'accounting.entries.post',
  label: { key: 'accounting.audit.entry', fallback: 'Post journal entry' },
  resourceKind: 'accounting.entry',
  schema: entrySchema,
  run: (input, work) => postManual(work, input),
})

defineAction<z.infer<typeof reverseSchema>>({
  id: 'accounting.entries.reverse',
  label: { key: 'accounting.audit.reverse', fallback: 'Reverse journal entry' },
  resourceKind: 'accounting.entry',
  schema: reverseSchema,
  run: (input, work) => reverseManual(work, input),
})

defineAction<{ id: string }>({
  id: 'accounting.months.lock',
  label: { key: 'accounting.audit.lock', fallback: 'Close accounting periods' },
  resourceKind: 'accounting.month',
  schema: monthsSchema,
  // Documents of the month must be in the books before it closes.
  first: async (_input, { ctx, scope, refuse }) => {
    const { waiting } = await refreshBooks(ctx, scope, { budget: 20_000, retryNow: true, patient: true })
    if (waiting) refuse('accounting.errors.stillWorking', 'Your documents are still being posted. Please try again in a few minutes.')
  },
  run: ({ id }, work) => lockUpTo(work, id),
})

defineAction<{ id: string }>({
  id: 'accounting.months.unlock',
  label: { key: 'accounting.audit.unlock', fallback: 'Reopen accounting periods' },
  resourceKind: 'accounting.month',
  schema: monthsSchema,
  run: ({ id }, work) => unlockFrom(work, id),
})

defineAction<SettingsInput>({
  id: 'accounting.settings.update',
  label: { key: 'accounting.audit.settings', fallback: 'Update accounting settings' },
  resourceKind: 'accounting.settings',
  schema: settingsSchema,
  run: (input, work) => saveSettings(work, input),
})

defineAction<BillAccountsInput>({
  id: 'accounting.bills.sort',
  label: { key: 'accounting.audit.billAccounts', fallback: 'Assign expense accounts to supplier bill' },
  resourceKind: 'purchasing.bill',
  schema: billAccountsSchema,
  run: (input, work) => saveBillAccounts(work, input),
})

defineAction<ImportInput>({
  id: 'accounting.bank.import',
  label: { key: 'accounting.audit.bankImport', fallback: 'Import bank statement' },
  resourceKind: 'accounting.account',
  schema: importSchema,
  run: (input, work) => importLines(work, input),
})

defineAction<{ accountId: string }>({
  id: 'accounting.bank.clear',
  label: { key: 'accounting.audit.bankClear', fallback: 'Delete unreconciled bank transactions' },
  resourceKind: 'accounting.account',
  schema: clearSchema,
  run: ({ accountId }, work) => clearLines(work, accountId),
})

defineAction<BankLineInput>({
  id: 'accounting.bank.change',
  label: { key: 'accounting.audit.bankLine', fallback: 'Reconcile bank transaction' },
  resourceKind: 'accounting.bank_line',
  schema: bankLineSchema,
  run: (input, work) => changeLine(work, input),
})
