import type { Dict } from '@open-mercato/shared/lib/i18n/context'

/**
 * The dictionary for one language is about 2 MB. Pages used to carry all of it in their HTML, on every load. They now
 * carry only its version, and the browser downloads the dictionary once from an address that never changes its content.
 */
export function dictionaryHref(locale: string, version: string): string {
  return `/api/i18n/dictionaries/${encodeURIComponent(locale)}/${encodeURIComponent(version)}`
}

// On globalThis, because Next.js loads this file separately for layouts, for the server render of client components and
// for API routes. The layout writes here, and the other two read.
const GLOBAL_KEY = '__flexmaticaDictionaries__'

type DictionaryGlobalScope = typeof globalThis & { [GLOBAL_KEY]?: Map<string, Dict> }

function serverDictionaries(): Map<string, Dict> {
  const scope = globalThis as DictionaryGlobalScope
  return (scope[GLOBAL_KEY] ??= new Map())
}

export function storeServerDictionary(version: string, dict: Dict): void {
  serverDictionaries().set(version, dict)
}

export function readServerDictionary(version: string): Dict {
  const dict = serverDictionaries().get(version)
  if (!dict) throw new Error(`[internal] Dictionary ${version} was not published before rendering`)
  return dict
}
