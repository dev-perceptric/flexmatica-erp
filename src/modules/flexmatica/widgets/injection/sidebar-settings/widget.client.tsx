"use client"

import * as React from 'react'
import { usePathname } from 'next/navigation'
import { Settings } from 'lucide-react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { SidebarLink } from '../../../components/SidebarLink'

export default function SidebarSettingsWidget() {
  const t = useT()
  const pathname = usePathname()
  return <SidebarLink href="/backend/settings" label={t('backend.nav.settings', 'Settings')} icon={<Settings className="size-4" />} last active={pathname === '/backend/settings'} />
}
