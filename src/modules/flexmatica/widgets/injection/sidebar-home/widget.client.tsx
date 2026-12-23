"use client"

import * as React from 'react'
import { usePathname } from 'next/navigation'
import { House } from 'lucide-react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { SidebarLink } from '../../../components/SidebarLink'

export default function SidebarHomeWidget() {
  const t = useT()
  const pathname = usePathname()
  return <SidebarLink href="/backend" label={t('flexmatica.menu.home', 'Home')} icon={<House className="size-4" />} active={pathname === '/backend'} />
}
