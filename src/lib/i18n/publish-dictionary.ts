import { createHash } from 'node:crypto'
import type { Dict } from '@open-mercato/shared/lib/i18n/context'
import { storeServerDictionary } from './dictionary-store'

const versions = new WeakMap<Dict, string>()

/** Depends only on the texts, so every server that runs the same build gives the same version. */
export function dictionaryVersion(dict: Dict): string {
  const known = versions.get(dict)
  if (known) return known
  const entries = Object.entries(dict).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  const version = createHash('sha256').update(JSON.stringify(entries)).digest('hex').slice(0, 16)
  versions.set(dict, version)
  return version
}

/** Makes a dictionary readable for the server render of client components. Returns the version to send to the browser. */
export function publishDictionary(locale: string, dict: Dict): string {
  const version = `${locale}-${dictionaryVersion(dict)}`
  storeServerDictionary(version, dict)
  return version
}
