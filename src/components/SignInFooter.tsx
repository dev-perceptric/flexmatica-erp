"use client"

import { usePathname } from 'next/navigation'
import { LanguageSwitcher } from '@open-mercato/ui/frontend/LanguageSwitcher'

/** Lets people choose their language before they sign in. */
export function SignInFooter() {
  if (usePathname() !== '/login') return null
  return (
    <footer className="flex w-full justify-end border-t bg-background px-4 py-3">
      <LanguageSwitcher />
    </footer>
  )
}
