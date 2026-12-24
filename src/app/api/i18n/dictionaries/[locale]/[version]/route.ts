import '@/lib/i18n/register-dictionary-loader'
import { bootstrap } from '@/bootstrap-api'
import type { Locale } from '@open-mercato/shared/lib/i18n/config'
import { isSupportedLocale } from '@open-mercato/shared/lib/i18n/locale-registry'
import { loadDictionary } from '@open-mercato/shared/lib/i18n/server'
import { publishDictionary } from '@/lib/i18n/publish-dictionary'

bootstrap()

export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ locale: string; version: string }> }

/** The texts of the app in one language. Public, like the sign-in page that needs them: they hold no company data. */
export async function GET(_req: Request, { params }: RouteContext): Promise<Response> {
  const { locale, version } = await params
  // Each dictionary stays in memory, so only languages that the app has may load one.
  if (!isSupportedLocale(locale)) return Response.json({ error: 'Not found' }, { status: 404, headers: { 'cache-control': 'no-store' } })
  const dict = await loadDictionary(locale as Locale)
  // During a deploy, a page from the other release can ask for its own version here. It gets the texts of this release,
  // but must not keep them under that address.
  const current = publishDictionary(locale, dict) === version
  return Response.json(dict, { headers: { 'cache-control': current ? 'public, max-age=31536000, immutable' : 'no-store' } })
}
