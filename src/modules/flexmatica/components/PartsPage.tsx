"use client"

import * as React from 'react'
import { useRouter } from 'next/navigation'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useOrganizationScopeVersion } from '@open-mercato/shared/lib/frontend/useOrganizationScope'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { ErrorMessage, LoadingMessage } from '@open-mercato/ui/backend/detail'
import { PageHeader } from '@open-mercato/ui/backend/Page'
import { readApiResultOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { Button } from '@open-mercato/ui/primitives/button'
import { SwitchField } from '@open-mercato/ui/primitives/switch-field'
import { PARTS, type Part } from '../lib/parts'
import type { PartsView } from '../types'
import { partTexts } from './partTexts'

const URL = '/api/flexmatica/parts'

/** Extra features that a company can add to its menu. */
export default function PartsPage() {
  const t = useT()
  const router = useRouter()
  const queryClient = useQueryClient()
  const scopeVersion = useOrganizationScopeVersion()
  const queryKey = ['flexmatica', 'parts', scopeVersion]
  const loadError = t('flexmatica.parts.loadError', 'We could not load the extra features.')
  const { data, isLoading, error, refetch } = useQuery({ queryKey, queryFn: () => readApiResultOrThrow<PartsView>(URL, undefined, { errorMessage: loadError }) })
  const texts = partTexts(t)

  const change = useMutation({
    mutationFn: (body: { part: Part; on: boolean }) =>
      readApiResultOrThrow<Pick<PartsView, 'parts'>>(URL, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }, { errorMessage: t('flexmatica.parts.saveError', 'We could not save this. Please try again.') }),
    onSuccess: ({ parts }, { part, on }) => {
      queryClient.setQueryData<PartsView>(queryKey, (old) => old && { ...old, parts })
      flash(on ? t('flexmatica.parts.turnedOn', '{name} is now in the menu.', { name: texts[part].name }) : t('flexmatica.parts.turnedOff', '{name} is no longer in the menu.', { name: texts[part].name }), 'success')
      window.dispatchEvent(new Event('om:refresh-sidebar'))
      // The top bar is drawn on the server.
      router.refresh()
    },
    onError: (failed) => flash(failed.message, 'error'),
  })

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('flexmatica.parts.title', 'Extra features')}
        description={t('flexmatica.parts.description', 'Turn on what {company} needs. Turning something off only takes it out of the menu, and nothing is deleted.', { company: data?.companyName || t('flexmatica.parts.yourCompany', 'your company') })}
      />
      {isLoading ? <LoadingMessage label={t('flexmatica.parts.loading', 'Loading extra features…')} /> : null}
      {error ? <ErrorMessage label={loadError} action={<Button type="button" variant="outline" size="sm" onClick={() => { void refetch() }}>{t('app.actions.retry', 'Try again')}</Button>} /> : null}
      {data ? (
        <ul className="max-w-3xl divide-y rounded-lg border bg-card">
          {PARTS.map((part) => (
            <li key={part} className="p-4">
              <SwitchField
                label={texts[part].name}
                description={texts[part].hint}
                checked={data.parts.includes(part)}
                disabled={change.isPending}
                onCheckedChange={(on) => change.mutate({ part, on })}
              />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
