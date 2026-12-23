"use client"

import * as React from 'react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { CrudForm, type CrudField } from '@open-mercato/ui/backend/CrudForm'
import { createCrudFormError } from '@open-mercato/ui/backend/utils/serverErrors'
import { Button } from '@open-mercato/ui/primitives/button'
import { messageOf } from './save'

/** What a step can do besides saving. */
export type Moves = { back: () => void; next: () => void }
const FORM = 'setup-step'
const AGAIN = 'again'

/** The row of buttons under a step. */
export function StepButtons({ back, children }: { back: () => void; children: React.ReactNode }) {
  const t = useT()
  return (
    <div className="mt-8 flex flex-wrap items-center gap-2 border-t pt-4">
      <Button type="button" variant="ghost" onClick={back}>{t('flexmatica.guide.back', 'Back')}</Button>
      <div className="ml-auto flex flex-wrap items-center justify-end gap-2">{children}</div>
    </div>
  )
}

type StepFormProps = {
  fields: CrudField[]
  initialValues: Record<string, unknown>
  /** Throws when it could not save. The form then shows why and keeps what was typed. */
  save: (values: Record<string, unknown>) => Promise<void>
  /** `again` is true when someone wants to add another one. */
  onSaved: (again: boolean) => Promise<void> | void
  moves: Moves
  /** The button that saves and starts over, for example "Save and add another product". */
  againLabel?: string
}

export function StepForm({ fields, initialValues, save, onSaved, moves, againLabel }: StepFormProps) {
  const t = useT()
  const [isBusy, setBusy] = React.useState(false)

  return (
    <>
      <CrudForm<Record<string, unknown>>
        embedded
        hideFooterActions
        disableOptimisticLock
        formId={FORM}
        fields={fields}
        initialValues={initialValues}
        onSubmit={async (values, context) => {
          setBusy(true)
          try {
            await save(values)
            await onSaved(context?.submitter?.value === AGAIN)
          } catch (error) {
            throw error instanceof Error && error.message.startsWith('[internal]') ? createCrudFormError(messageOf(error, t)) : error
          } finally {
            setBusy(false)
          }
        }}
      />
      <StepButtons back={moves.back}>
        <Button type="button" variant="ghost" disabled={isBusy} onClick={moves.next}>{t('flexmatica.guide.skip', 'Skip this')}</Button>
        {againLabel ? <Button type="submit" form={FORM} name="then" value={AGAIN} variant="outline" disabled={isBusy}>{againLabel}</Button> : null}
        <Button type="submit" form={FORM} disabled={isBusy}>{isBusy ? t('flexmatica.guide.saving', 'Saving…') : t('flexmatica.guide.save', 'Save and continue')}</Button>
      </StepButtons>
    </>
  )
}
