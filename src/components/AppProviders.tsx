"use client"

import type { ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import type { Locale } from '@open-mercato/shared/lib/i18n/config'
import { ThemeProvider } from '@open-mercato/ui/theme/ThemeProvider'
import { QueryProvider } from '@open-mercato/ui/theme/QueryProvider'
import { FrontendLayout } from '@open-mercato/ui/frontend/Layout'
import { ClientBootstrapProvider, resolveClientBootstrapProfile } from '@/components/ClientBootstrap'
import { DictionaryProvider } from '@/components/DictionaryProvider'
import { GlobalNoticeBars } from '@/components/GlobalNoticeBars'
import { ComponentOverridesBootstrap } from '@/components/ComponentOverridesBootstrap'
import { ContentSecurityPolicyProvider } from '@open-mercato/ui/theme/ContentSecurityPolicyProvider'

type AppProvidersProps = {
  children: ReactNode
  locale: Locale
  dictionaryVersion: string
  localeLocked: boolean
  supportedLocales: readonly Locale[]
  noticeBarsEnabled: boolean
  nonce?: string
}

export function AppProviders({ children, locale, dictionaryVersion, localeLocked, supportedLocales, noticeBarsEnabled, nonce }: AppProvidersProps) {
  const profile = resolveClientBootstrapProfile(usePathname())
  return (
    <ContentSecurityPolicyProvider nonce={nonce}>
      <DictionaryProvider locale={locale} dictionaryVersion={dictionaryVersion} localeLocked={localeLocked} supportedLocales={supportedLocales}>
        <ClientBootstrapProvider profile={profile}>
          <ComponentOverridesBootstrap profile={profile}>
            <ThemeProvider>
              <QueryProvider>
                <FrontendLayout>{children}</FrontendLayout>
                {noticeBarsEnabled ? <GlobalNoticeBars /> : null}
              </QueryProvider>
            </ThemeProvider>
          </ComponentOverridesBootstrap>
        </ClientBootstrapProvider>
      </DictionaryProvider>
    </ContentSecurityPolicyProvider>
  )
}
