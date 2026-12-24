"use client"

import * as React from 'react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import type { CrudField } from '@open-mercato/ui/backend/CrudForm'
import type { SetupGuide } from '../../types'
import { Added } from './Added'
import { send, textFrom } from './save'
import { StepForm, type Moves } from './StepForm'

export function CustomerStep({ guide: { customers, scope }, reload, moves }: { guide: SetupGuide; reload: () => Promise<void>; moves: Moves }) {
  const t = useT()
  const [isAdding, setAdding] = React.useState(!customers.length)
  const [round, setRound] = React.useState(0)

  const fields = React.useMemo<CrudField[]>(() => {
    const onlyFor = (equals: 'company' | 'person') => ({ visibleWhen: { field: 'kind', equals } })
    return [
      {
        id: 'kind',
        type: 'select',
        label: t('flexmatica.guide.customer.fields.kind', 'Customer type'),
        options: [{ value: 'company', label: t('flexmatica.guide.customer.fields.company', 'A company') }, { value: 'person', label: t('flexmatica.guide.customer.fields.person', 'An individual') }],
        required: true,
      },
      { id: 'name', type: 'text', label: t('flexmatica.guide.customer.fields.companyName', 'Company name'), required: true, ...onlyFor('company') },
      { id: 'firstName', type: 'text', label: t('flexmatica.guide.customer.fields.firstName', 'First name'), required: true, layout: 'half', ...onlyFor('person') },
      { id: 'lastName', type: 'text', label: t('flexmatica.guide.customer.fields.lastName', 'Last name'), required: true, layout: 'half', ...onlyFor('person') },
      { id: 'email', type: 'text', label: t('flexmatica.guide.customer.fields.email', 'Email'), placeholder: t('flexmatica.guide.optional', 'Optional'), description: t('flexmatica.guide.customer.fields.emailHint', 'Quotes and invoices can go here.') },
    ]
  }, [t])

  if (!isAdding) {
    return <Added href="/backend/customers/companies" moves={moves} addLabel={t('flexmatica.guide.customer.add', 'Add another customer')} onAdd={() => setAdding(true)} items={customers} />
  }

  const save = async (values: Record<string, unknown>) => {
    const primaryEmail = textFrom(values.email) || undefined
    if (values.kind === 'person') {
      const firstName = textFrom(values.firstName)
      const lastName = textFrom(values.lastName)
      await send('POST', '/api/customers/people', { ...scope, firstName, lastName, displayName: `${firstName} ${lastName}`, primaryEmail })
    } else {
      await send('POST', '/api/customers/companies', { ...scope, displayName: textFrom(values.name), primaryEmail })
    }
  }

  return (
    <StepForm
      key={round}
      fields={fields}
      initialValues={{ kind: 'company' }}
      save={save}
      onSaved={async (again) => {
        await reload()
        if (again) setRound(round + 1)
        else moves.next()
      }}
      moves={moves}
      againLabel={t('flexmatica.guide.saveAndAdd', 'Save and add another')}
    />
  )
}
