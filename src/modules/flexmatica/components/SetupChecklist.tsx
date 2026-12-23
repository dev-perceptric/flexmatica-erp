"use client"

import * as React from 'react'
import Link from 'next/link'
import { CheckCircle2, ChevronRight, Circle } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { hasFeature } from '@open-mercato/shared/security/features'
import { useOrganizationScopeVersion } from '@open-mercato/shared/lib/frontend/useOrganizationScope'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { useBackendChrome } from '@open-mercato/ui/backend/BackendChromeProvider'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { readApiResultOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { Button } from '@open-mercato/ui/primitives/button'
import { Progress } from '@open-mercato/ui/primitives/progress'
import type { SetupStep, SetupView } from '../types'

const URL = '/api/flexmatica/setup'

/** The first steps in a new company, on the home page until they are done or someone hides them. */
export function SetupChecklist() {
  const t = useT()
  const queryClient = useQueryClient()
  const scopeVersion = useOrganizationScopeVersion()
  const { payload } = useBackendChrome()
  const mayManage = hasFeature(payload?.grantedFeatures ?? [], 'flexmatica.setup.manage')
  const queryKey = ['flexmatica', 'setup', scopeVersion]
  const { data } = useQuery({ queryKey, queryFn: () => readApiResultOrThrow<SetupView>(URL), enabled: mayManage })
  const hide = useMutation({
    mutationFn: () => readApiResultOrThrow<SetupView>(URL, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ hidden: true }) }),
    onSuccess: (view) => queryClient.setQueryData(queryKey, view),
    onError: () => flash(t('flexmatica.setup.hideError', 'We could not hide the list. Please try again.'), 'error'),
  })

  const steps: Record<SetupStep, { href: string; name: string; hint: string }> = {
    company: { href: '/backend/config/invoices', name: t('flexmatica.setup.company', 'Add your business address'), hint: t('flexmatica.setup.companyHint', 'It is printed on your quotes, invoices and purchase orders.') },
    currency: { href: '/backend/currencies', name: t('flexmatica.setup.currency', 'Choose your main currency'), hint: t('flexmatica.setup.currencyHint', 'Your reports add everything up in this currency.') },
    warehouse: { href: '/backend/wms/warehouses', name: t('flexmatica.setup.warehouse', 'Add a warehouse'), hint: t('flexmatica.setup.warehouseHint', 'A shop, a stockroom or a garage works too.') },
    location: { href: '/backend/wms/locations', name: t('flexmatica.setup.location', 'Add a shelf in the warehouse'), hint: t('flexmatica.setup.locationHint', 'Stock always has a place. One shelf is enough to start.') },
    product: { href: '/backend/catalog/products/create', name: t('flexmatica.setup.product', 'Add your first product'), hint: t('flexmatica.setup.productHint', 'A name and a price are enough to start.') },
    stock: { href: '/backend/wms/inventory', name: t('flexmatica.setup.stock', 'Enter what you have in stock'), hint: t('flexmatica.setup.stockHint', 'After this, orders and receipts keep the numbers up to date.') },
    customer: { href: '/backend/customers/companies/create', name: t('flexmatica.setup.customer', 'Add your first customer'), hint: t('flexmatica.setup.customerHint', 'A company or a person you sell to. You can also bring in people from a spreadsheet.') },
    team: { href: '/backend/users/create', name: t('flexmatica.setup.team', 'Invite someone from your team'), hint: t('flexmatica.setup.teamHint', 'Their role decides what they can see and change.') },
    order: { href: '/backend/sales/documents/create?kind=order', name: t('flexmatica.setup.order', 'Make your first order'), hint: t('flexmatica.setup.orderHint', 'You can start with a quote and turn it into an order later.') },
  }

  if (!mayManage || !data || data.hidden || data.steps.every((step) => step.done)) return null
  const done = data.steps.filter((step) => step.done).length

  return (
    <section className="rounded-lg border bg-card p-4 sm:p-6" aria-labelledby="flexmatica-setup">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 id="flexmatica-setup" className="text-lg font-semibold">{t('flexmatica.setup.title', 'Set up your company')}</h2>
          <p className="text-sm text-muted-foreground">{t('flexmatica.setup.progress', '{done} of {total} steps done', { done, total: data.steps.length })}</p>
        </div>
        <Button type="button" variant="ghost" size="sm" disabled={hide.isPending} onClick={() => hide.mutate()}>{t('flexmatica.setup.hide', 'Hide this list')}</Button>
      </div>
      <Progress className="my-4" value={done} max={data.steps.length} aria-hidden="true" />
      <ol className="grid gap-x-6 sm:grid-cols-2">
        {data.steps.map(({ id, done: isDone }) => (
          <li key={id}>
            {isDone ? (
              <p className="flex items-center gap-3 px-2 py-3 text-sm text-muted-foreground">
                <CheckCircle2 className="size-5 shrink-0 text-status-success-icon" aria-label={t('flexmatica.setup.done', 'Done')} />
                {steps[id].name}
              </p>
            ) : (
              <Link href={steps[id].href} className="flex items-center gap-3 rounded-md px-2 py-3 text-sm hover:bg-muted">
                <Circle className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="flex-1">
                  <span className="block font-medium">{steps[id].name}</span>
                  <span className="block text-muted-foreground">{steps[id].hint}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              </Link>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}
