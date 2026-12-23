"use client"

import * as React from 'react'
import Link from 'next/link'
import { CheckCircle2, Plus } from 'lucide-react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { Button } from '@open-mercato/ui/primitives/button'
import { StepButtons, type Moves } from './StepForm'

const SHOWN = 5

type AddedProps = {
  items: Array<{ id: string; name: string; detail?: string | null }>
  /** Where the whole list is. */
  href: string
  moves: Moves
  /** Shows the form again. */
  addLabel?: string
  onAdd?: () => void
}

/** What is there already, so nobody enters it twice. */
export function Added({ items, href, moves, addLabel, onAdd }: AddedProps) {
  const t = useT()
  return (
    <>
      <ul className="divide-y rounded-lg border" aria-label={t('flexmatica.guide.added', 'Already added')}>
        {items.slice(0, SHOWN).map(({ id, name, detail }) => (
          <li key={id} className="flex items-center gap-3 px-4 py-3 text-sm">
            <CheckCircle2 className="size-5 shrink-0 text-status-success-icon" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
            {detail ? <span className="shrink-0 text-muted-foreground">{detail}</span> : null}
          </li>
        ))}
      </ul>
      <Link href={href} className="mt-3 inline-block text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground">
        {items.length > SHOWN ? t('flexmatica.guide.seeAll', 'See them all') : t('flexmatica.guide.change', 'Change or add details')}
      </Link>
      <StepButtons back={moves.back}>
        {onAdd ? <Button type="button" variant="outline" onClick={onAdd}><Plus aria-hidden="true" />{addLabel}</Button> : null}
        <Button type="button" onClick={moves.next}>{t('flexmatica.guide.continue', 'Continue')}</Button>
      </StepButtons>
    </>
  )
}
