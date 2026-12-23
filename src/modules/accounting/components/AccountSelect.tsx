"use client"

import * as React from 'react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@open-mercato/ui/primitives/select'
import { SECTIONS, type Account, type Section } from '../types'
import { sectionName } from './words'

type Choice = Pick<Account, 'id' | 'number' | 'name'> & { section?: Section | null }
type Props = { choices: Choice[]; value: string | null; onChange: (id: string) => void; label: string; disabled?: boolean; placeholder?: string; size?: 'sm' | 'default' }

/** A list of accounts, sorted by what they are for. Typing a number jumps to it. */
export function AccountSelect({ choices, value, onChange, label, disabled, placeholder, size }: Props) {
  const t = useT()
  const sections = [...(Object.keys(SECTIONS) as Section[]), null]
  const item = (choice: Choice) => <SelectItem key={choice.id} value={choice.id}>{`${choice.number} ${choice.name}`}</SelectItem>
  return (
    <Select value={value ?? ''} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger aria-label={label} size={size} className="w-full min-w-0"><SelectValue placeholder={placeholder ?? t('accounting.fields.chooseAccount', 'Choose an account')} /></SelectTrigger>
      <SelectContent>
        {sections.map((section) => {
          const own = choices.filter((choice) => (choice.section ?? null) === section)
          if (!own.length) return null
          return section ? <SelectGroup key={section}><SelectLabel>{sectionName(t, section)}</SelectLabel>{own.map(item)}</SelectGroup> : own.map(item)
        })}
      </SelectContent>
    </Select>
  )
}
