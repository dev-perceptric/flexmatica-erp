"use client"

import * as React from 'react'
import Link from 'next/link'
import { CheckCircle2, Circle } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { hasFeature } from '@open-mercato/shared/security/features'
import { useOrganizationScopeVersion } from '@open-mercato/shared/lib/frontend/useOrganizationScope'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { useBackendChrome } from '@open-mercato/ui/backend/BackendChromeProvider'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { readApiResultOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { Button } from '@open-mercato/ui/primitives/button'
import { Progress } from '@open-mercato/ui/primitives/progress'
import { Picture } from '../../../components/pictures/Picture'
import type { SetupView } from '../types'
import { stepTexts } from './setup/texts'

const URL = '/api/flexmatica/setup'

/** The setup guide on the home page, until every step is done or someone hides it. */
export function SetupChecklist() {
  const t = useT()
  const queryClient = useQueryClient()
  const scopeVersion = useOrganizationScopeVersion()
  const { payload } = useBackendChrome()
  const mayManage = hasFeature(payload?.grantedFeatures ?? [], 'flexmatica.setup.manage')
  const queryKey = ['flexmatica', 'setup', 'home', scopeVersion]
  const { data } = useQuery({ queryKey, queryFn: () => readApiResultOrThrow<SetupView>(URL), enabled: mayManage })
  const hide = useMutation({
    mutationFn: () => readApiResultOrThrow<SetupView>(URL, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ hidden: true }) }),
    onSuccess: (view) => {
      queryClient.setQueryData(queryKey, view)
      flash(t('flexmatica.setup.hidden', 'Hidden. You can open the setup guide again under Settings.'), 'success')
    },
    onError: () => flash(t('flexmatica.setup.hideError', 'We could not hide the list. Please try again.'), 'error'),
  })

  const next = data?.steps.find((step) => !step.done)
  if (!mayManage || !data || data.hidden || !next) return null
  const texts = stepTexts(t)
  const done = data.steps.filter((step) => step.done).length

  return (
    <section className="grid items-center gap-6 rounded-xl border bg-card p-5 sm:p-6 md:grid-cols-3" aria-labelledby="flexmatica-setup">
      <div className="min-w-0 md:col-span-2">
        <h2 id="flexmatica-setup" className="text-lg font-semibold">{t('flexmatica.setup.title', 'Set up your company')}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t('flexmatica.setup.progress', '{done} of {total} steps done', { done, total: data.steps.length })}</p>
        <Progress className="my-4" value={done} max={data.steps.length} aria-hidden="true" />
        <ol className="grid gap-x-6 sm:grid-cols-2">
          {data.steps.map(({ id, done: isDone }) => (
            <li key={id}>
              <Link href={`/backend/setup?step=${id}`} className={`flex items-center gap-3 rounded-md px-2 py-2 text-sm hover:bg-muted ${isDone ? 'text-muted-foreground' : 'font-medium'}`}>
                {isDone ? <CheckCircle2 className="size-5 shrink-0 text-status-success-icon" aria-label={t('flexmatica.guide.done', 'Done')} /> : <Circle className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />}
                {texts[id].name}
              </Link>
            </li>
          ))}
        </ol>
        <div className="mt-5 flex flex-wrap gap-2">
          <Button asChild><Link href={done ? `/backend/setup?step=${next.id}` : '/backend/setup'}>{done ? t('flexmatica.setup.continue', 'Continue setup') : t('flexmatica.setup.start', 'Start setup')}</Link></Button>
          <Button type="button" variant="ghost" disabled={hide.isPending} onClick={() => hide.mutate()}>{t('flexmatica.setup.hide', 'Hide this list')}</Button>
        </div>
      </div>
      <div className="hidden md:block"><Picture name={done ? texts[next.id].picture : 'shop'} className="mx-auto max-w-64" /></div>
    </section>
  )
}
