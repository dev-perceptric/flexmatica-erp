import type { EntityManager } from '@mikro-orm/postgresql'
import { lineAmount } from '../../../lib/amounts'
import type { Resolver, Scope } from '../../../lib/commandScope'
import type { Work } from '../commands/action'
import { AccountingBillLineAccount, AccountingPosting } from '../data/entities'
import type { BillAccountsInput } from '../data/validators'
import { SECTIONS, type BillAccounts } from '../types'
import { JURISDICTION } from './chart'
import { accountOfBillLine, BILL_LINES } from './drafts'
import { loadLedger } from './ledger'
import { readSettings } from './settings'

type Line = Parameters<typeof accountOfBillLine>[0] & { id: string; name: string; currency: string }
const linesOf = (em: EntityManager, scope: Scope, billId: string): Promise<Line[]> =>
  em.execute<Line[]>(`select x.*, l.name, b.currency_code as currency from (${BILL_LINES}) x join purchasing_bill_lines l on l.id = x.id join purchasing_bills b on b.id = l.bill_id order by l.position`, [billId, scope.tenantId, scope.organizationId])

/** Costs, equipment and money paid in advance. The other accounts are filled by documents. */
const CHOICES = `select a.id, a.number, coalesce(a.description, a.number) as name from ledger_accounts a join ledger_account_types t on t.id = a.account_type_id
  join ledger_account_groups g on g.id = t.account_group_id and g.jurisdiction = '${JURISDICTION}'
  where a.tenant_id = ? and a.organization_id = ? and a.deleted_at is null and (g.code in ('${SECTIONS.expense}', '${SECTIONS.costOfSales}') or (g.code = '${SECTIONS.asset}' and t.number not in ('100', '110', '120'))) order by g.code desc, a.number`

export async function readBillAccounts(ctx: Resolver, scope: Scope, billId: string): Promise<BillAccounts> {
  const em = ctx.resolve<EntityManager>('em').fork()
  const settings = await readSettings(ctx, scope)
  if (!settings) return { started: false, entryId: null, lines: [], choices: [] }
  const [ledger, posting, lines, choices] = await Promise.all([
    loadLedger(em.fork(), scope),
    em.fork().findOne(AccountingPosting, { ...scope, kind: 'bill', sourceId: billId }),
    linesOf(em.fork(), scope, billId),
    em.fork().execute<BillAccounts['choices']>(CHOICES, [scope.tenantId, scope.organizationId]),
  ])
  return {
    started: true,
    entryId: posting?.entryId ?? null,
    choices,
    lines: lines.map((line) => {
      const target = accountOfBillLine(line, posting?.basis.accounts)
      const accountId = typeof target === 'string' ? settings.accounts[target] : target.id
      return {
        id: line.id,
        name: line.name,
        amount: lineAmount({ quantity: line.quantity, unitCost: line.unit_cost }, line.currency),
        currency: line.currency,
        accountId,
        accountName: ledger?.accounts.get(accountId)?.name ?? null,
        canChoose: target !== 'goodsReceived',
      }
    }),
  }
}

export async function saveBillAccounts({ em, scope, refuse }: Work, { id, lines }: BillAccountsInput): Promise<string> {
  const [own, choices, [bill]] = await Promise.all([
    linesOf(em.fork(), scope, id),
    em.fork().execute<Array<{ id: string }>>(CHOICES, [scope.tenantId, scope.organizationId]),
    em.fork().execute<Array<{ supplier_id: string }>>('select supplier_id from purchasing_bills where id = ? and tenant_id = ? and organization_id = ?', [id, scope.tenantId, scope.organizationId]),
  ])
  if (!bill) return refuse('app.errors.notFound', 'This record no longer exists.', undefined, 404)
  const now = new Date()
  const known = await em.find(AccountingBillLineAccount, { ...scope, billLineId: { $in: lines.map((line) => line.billLineId) } })
  for (const { billLineId, accountId } of lines) {
    const line = own.find((entry) => entry.id === billLineId)
    if (!line || accountOfBillLine(line) === 'goodsReceived') return refuse('accounting.errors.lineChanged', 'Someone else worked on this line already. Reload the page to see it.', undefined, 409)
    if (!choices.some((choice) => choice.id === accountId)) refuse('accounting.errors.noAccount', 'One of these accounts no longer exists. Choose another one.')
    const saved = known.find((entry) => entry.billLineId === billLineId)
    if (saved) em.assign(saved, { accountId, updatedAt: now })
    else em.persist(em.create(AccountingBillLineAccount, { ...scope, billLineId, supplierId: bill.supplier_id, accountId, createdAt: now, updatedAt: now }))
  }
  await em.flush()
  // Without a version the bill counts as changed, so its entry is made again.
  await em.nativeUpdate(AccountingPosting, { ...scope, kind: 'bill', sourceId: id }, { version: '' })
  return id
}
