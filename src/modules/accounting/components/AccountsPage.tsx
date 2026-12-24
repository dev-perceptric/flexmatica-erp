"use client"

import * as React from 'react'
import Link from 'next/link'
import { Pencil, Trash2 } from 'lucide-react'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import { useConfirmDialog } from '@open-mercato/ui/backend/confirm-dialog'
import { Page, PageBody, PageHeader } from '@open-mercato/ui/backend/Page'
import { RowActions } from '@open-mercato/ui/backend/RowActions'
import { Button } from '@open-mercato/ui/primitives/button'
import { formatMoney } from '../../../lib/format'
import { SECTIONS, type Account, type AccountList, type Section as SectionId } from '../types'
import { AccountDialog } from './AccountDialog'
import { Started } from './Started'
import { useBooks, useBooksActions, useMay } from './useBooks'
import { sectionName } from './words'

export function AccountsPage() {
  const t = useT()
  const accounts = useBooks<AccountList>('accounts')
  const may = useMay()
  const [editing, setEditing] = React.useState<Account | 'new' | null>(null)
  return (
    <Page>
      <PageHeader
        title={t('accounting.accounts.title', 'Chart of accounts')}
        description={t('accounting.accounts.description', 'Every account in your general ledger, by type. You can rename accounts and add your own.')}
        actions={accounts.data && may('manage') ? <Button type="button" onClick={() => setEditing('new')}>{t('accounting.accounts.add', 'Add account')}</Button> : null}
      />
      <PageBody>
        <Started from={accounts}>
          {(list) => (
            <>
              <AccountsTable list={list} onEdit={setEditing} />
              {editing ? <AccountDialog list={list} account={editing === 'new' ? null : editing} onClose={() => setEditing(null)} /> : null}
            </>
          )}
        </Started>
      </PageBody>
    </Page>
  )
}

function AccountsTable({ list, onEdit }: { list: AccountList; onEdit: (account: Account) => void }) {
  const t = useT()
  const locale = useLocale()
  const may = useMay()
  const { send } = useBooksActions()
  const { confirm, ConfirmDialogElement } = useConfirmDialog()
  const inUse = new Set(Object.values(list.roles))
  const remove = async (account: Account) => {
    const sure = await confirm({
      title: t('accounting.accounts.deleteTitle', 'Delete {account}?', { account: `${account.number} ${account.name}` }),
      text: t('accounting.accounts.deleteText', 'This account has no postings, so no balances change.'),
      confirmText: t('app.actions.delete', 'Delete'),
      cancelText: t('app.actions.close', 'Close'),
      variant: 'destructive',
    })
    if (sure) await send({ method: 'DELETE', url: `/api/accounting/accounts/${account.id}`, updatedAt: account.updatedAt, resourceKind: 'accounting.account' }, t('accounting.accounts.deleted', 'Account deleted.'))
  }

  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <table className="w-full text-sm">
        <caption className="sr-only">{t('accounting.accounts.title', 'Chart of accounts')}</caption>
        <thead>
          <tr className="border-b text-left text-muted-foreground">
            <th scope="col" className="px-4 py-3 font-medium">{t('accounting.fields.account', 'Account')}</th>
            <th scope="col" className="hidden px-4 py-3 font-medium sm:table-cell">{t('accounting.fields.accountKind', 'Account type')}</th>
            <th scope="col" className="px-4 py-3 text-right font-medium">{t('accounting.fields.balance', 'Balance')}</th>
            <td className="w-12" />
          </tr>
        </thead>
        {(Object.keys(SECTIONS) as SectionId[]).map((section) => {
          const own = list.items.filter((account) => account.section === section)
          if (!own.length) return null
          return (
            <tbody key={section}>
              <tr><th scope="rowgroup" colSpan={4} className="bg-muted/50 px-4 py-2 text-left font-semibold">{sectionName(t, section)}</th></tr>
              {own.map((account) => (
                <tr key={account.id} className="border-b last:border-b-0">
                  <td className="px-4 py-3">
                    <Link href={`/backend/accounting/accounts/${account.id}`} className="font-medium underline-offset-4 hover:underline">{`${account.number} ${account.name}`}</Link>
                    {account.currency && account.currency !== list.currency ? <span className="text-muted-foreground">{` · ${account.currency}`}</span> : null}
                  </td>
                  <td className="hidden px-4 py-3 text-muted-foreground sm:table-cell">{account.typeName}</td>
                  <td className={`whitespace-nowrap px-4 py-3 text-right tabular-nums ${Number(account.balance) ? '' : 'text-muted-foreground'}`}>{formatMoney(account.balance, list.currency, locale)}</td>
                  <td className="pr-2 text-right">
                    {may('manage') ? (
                      <RowActions
                        items={[
                          { id: 'edit', label: t('app.actions.edit', 'Edit'), icon: <Pencil className="size-4" aria-hidden="true" />, onSelect: () => onEdit(account) },
                          ...(account.used || inUse.has(account.id) ? [] : [{ id: 'delete', label: t('app.actions.delete', 'Delete'), icon: <Trash2 className="size-4" aria-hidden="true" />, destructive: true, onSelect: () => { void remove(account) } }]),
                        ]}
                      />
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          )
        })}
      </table>
      {ConfirmDialogElement}
    </div>
  )
}
