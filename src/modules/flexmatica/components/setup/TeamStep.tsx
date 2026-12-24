"use client"

import * as React from 'react'
import { useQuery } from '@tanstack/react-query'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import type { CrudField } from '@open-mercato/ui/backend/CrudForm'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { readApiResultOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import type { SetupGuide } from '../../types'
import { Added } from './Added'
import { send, textFrom } from './save'
import { StepForm, type Moves } from './StepForm'

export function TeamStep({ guide: { team, scope, canEmail }, reload, moves }: { guide: SetupGuide; reload: () => Promise<void>; moves: Moves }) {
  const t = useT()
  const [isAdding, setAdding] = React.useState(!team.length)
  const [round, setRound] = React.useState(0)
  const { data: roles } = useQuery({
    queryKey: ['flexmatica', 'roles', scope.organizationId],
    queryFn: () => readApiResultOrThrow<{ items: Array<{ id: string; name: string }> }>('/api/auth/roles?page=1&pageSize=100').then(({ items }) => items.map(({ name }) => name).filter((name) => name !== 'superadmin')),
  })

  const fields = React.useMemo<CrudField[]>(() => {
    const names: Record<string, string> = {
      admin: t('flexmatica.guide.team.admin', 'Administrator: full access'),
      employee: t('flexmatica.guide.team.employee', 'Employee: daily operations, no access to settings'),
    }
    return [
      { id: 'name', type: 'text', label: t('flexmatica.guide.team.fields.name', 'Name'), required: true, layout: 'half' },
      { id: 'email', type: 'text', label: t('flexmatica.guide.team.fields.email', 'Email'), description: t('flexmatica.guide.team.fields.emailHint', 'Used to sign in.'), required: true, layout: 'half' },
      { id: 'role', type: 'select', label: t('flexmatica.guide.team.fields.role', 'Role'), options: (roles ?? []).map((name) => ({ value: name, label: names[name] ?? name })), description: t('flexmatica.guide.team.fields.roleHint', 'You can configure permissions under Settings, Roles.'), required: true },
      ...(canEmail ? [{
        id: 'how',
        type: 'select' as const,
        label: t('flexmatica.guide.team.fields.how', 'Access method'),
        options: [{ value: 'email', label: t('flexmatica.guide.team.fields.byEmail', 'Send an invitation by email') }, { value: 'password', label: t('flexmatica.guide.team.fields.byPassword', 'Set a temporary password') }],
        required: true,
      }] : []),
      {
        id: 'password',
        type: 'password',
        label: t('flexmatica.guide.team.fields.password', 'Temporary password'),
        description: t('flexmatica.guide.team.fields.passwordHint', 'Share it in person. The user can change it after signing in.'),
        required: true,
        ...(canEmail ? { visibleWhen: { field: 'how', equals: 'password' } } : {}),
      },
    ]
  }, [canEmail, roles, t])

  if (!isAdding) {
    return <Added href="/backend/users" moves={moves} addLabel={t('flexmatica.guide.team.add', 'Add another user')} onAdd={() => setAdding(true)} items={team} />
  }

  const save = async (values: Record<string, unknown>) => {
    const byEmail = canEmail && values.how === 'email'
    const { warning } = await send('POST', '/api/auth/users', {
      name: textFrom(values.name),
      email: textFrom(values.email),
      organizationId: scope.organizationId,
      roles: [textFrom(values.role)],
      ...(byEmail ? { sendInviteEmail: true } : { password: String(values.password ?? '') }),
    })
    if (warning) flash(t('flexmatica.guide.team.notSent', 'The user was added, but the invitation could not be sent. You can set a password under Settings, Users.'), 'warning')
  }

  return (
    <StepForm
      key={round}
      fields={fields}
      initialValues={{ role: 'employee', how: 'email' }}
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
