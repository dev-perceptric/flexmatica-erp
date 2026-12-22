/** Forms keep custom fields next to the other values, under `cf_` and their key. */
export const withFieldKeys = (custom: Record<string, unknown> | undefined): Record<string, unknown> =>
  Object.fromEntries(Object.entries(custom ?? {}).map(([key, value]) => [`cf_${key}`, value]))

/** The value of a custom field as people read it. */
export function asText(value: unknown, words: { yes: string; no: string }): string {
  if (Array.isArray(value)) return value.map((entry) => asText(entry, words)).join(', ')
  if (typeof value === 'boolean') return value ? words.yes : words.no
  if (value === null || value === undefined || value === '') return '—'
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}
