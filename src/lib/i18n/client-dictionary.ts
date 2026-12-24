import type { Dict } from '@open-mercato/shared/lib/i18n/context'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { reportTelemetryError } from '@open-mercato/shared/lib/telemetry/runtime'
import { dictionaryHref } from './dictionary-store'

const logger = createLogger('app').child({ component: 'client-dictionary' })
const RETRY_DELAYS_MS = [500, 1500]

const dictionaries = new Map<string, Promise<Dict>>()

async function fetchDictionary(href: string): Promise<Dict> {
  const response = await fetch(href)
  if (!response.ok) throw new Error(`[internal] Dictionary request failed with status ${response.status}`)
  return await response.json() as Dict
}

async function fetchWithRetries(href: string): Promise<Dict> {
  for (const delay of RETRY_DELAYS_MS) {
    try {
      return await fetchDictionary(href)
    } catch {
      await new Promise((resolve) => setTimeout(resolve, delay))
    }
  }
  return fetchDictionary(href)
}

/**
 * Returns the same promise for the same version, so React can wait for it while rendering.
 * It never rejects. Without a dictionary the app still works, with the English texts in the code.
 */
export function loadClientDictionary(locale: string, version: string): Promise<Dict> {
  const known = dictionaries.get(version)
  if (known) return known
  const pending = fetchWithRetries(dictionaryHref(locale, version)).catch((error: unknown): Dict => {
    reportTelemetryError(error, { module: 'i18n', code: 'i18n.dictionary_load_failed' })
    logger.error('Failed to load the dictionary; showing the texts from the code', { err: error })
    return {}
  })
  dictionaries.set(version, pending)
  return pending
}
