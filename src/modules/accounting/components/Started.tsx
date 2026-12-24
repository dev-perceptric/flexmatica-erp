"use client"

import * as React from 'react'
import Link from 'next/link'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { ErrorMessage, LoadingMessage } from '@open-mercato/ui/backend/detail'
import { Button } from '@open-mercato/ui/primitives/button'
import { PictureEmptyState } from '../../../components/pictures/PictureEmptyState'
import { NotStarted, useMay } from './useBooks'

type Loaded<T> = { data: T | undefined; error: Error | null; refetch: () => unknown }

/** Shows the books once they are loaded. Without accounting it shows how to start, on every page. */
export function Started<T>({ from: { data, error, refetch }, children }: { from: Loaded<T>; children: (data: T) => React.ReactNode }) {
  const t = useT()
  const may = useMay()
  if (error instanceof NotStarted) {
    return (
      <PictureEmptyState
        picture="papers"
        title={t('accounting.off.title', 'Accounting is not active')}
        description={may('manage') ? t('accounting.off.hint', 'Once active, invoices, bills, payments and inventory movements are posted to the general ledger automatically.') : t('accounting.off.ask', 'A user with accounting permissions can activate it.')}
        actions={may('manage') ? <Button asChild><Link href="/backend/accounting">{t('accounting.off.action', 'Set up accounting')}</Link></Button> : undefined}
      />
    )
  }
  if (!data && error) {
    return <ErrorMessage label={error.message || t('accounting.errors.load', 'We could not load your accounting data.')} action={<Button type="button" variant="outline" size="sm" onClick={() => { void refetch() }}>{t('app.actions.retry', 'Try again')}</Button>} />
  }
  if (!data) return <LoadingMessage label={t('accounting.loading', 'Updating your ledger…')} />
  return <>{children(data)}</>
}
