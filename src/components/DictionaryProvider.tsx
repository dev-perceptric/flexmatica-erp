"use client"

import { use, type ReactNode } from 'react'
import type { Locale } from '@open-mercato/shared/lib/i18n/config'
import { I18nProvider } from '@open-mercato/shared/lib/i18n/context'
import { loadClientDictionary } from '@/lib/i18n/client-dictionary'
import { readServerDictionary } from '@/lib/i18n/dictionary-store'

type DictionaryProviderProps = {
  children: ReactNode
  locale: Locale
  /** From `publishDictionary`. Never pass the dictionary itself: it would end up in the HTML of every page. */
  dictionaryVersion: string
  localeLocked: boolean
  supportedLocales: readonly Locale[]
}

/** `I18nProvider`, with a dictionary that the browser downloads once and keeps. The server's HTML stays on screen meanwhile. */
export function DictionaryProvider({ children, locale, dictionaryVersion, localeLocked, supportedLocales }: DictionaryProviderProps) {
  const dict = typeof window === 'undefined'
    ? readServerDictionary(dictionaryVersion)
    : use(loadClientDictionary(locale, dictionaryVersion))
  return (
    <I18nProvider locale={locale} dict={dict} localeLocked={localeLocked} supportedLocales={supportedLocales}>
      {children}
    </I18nProvider>
  )
}
