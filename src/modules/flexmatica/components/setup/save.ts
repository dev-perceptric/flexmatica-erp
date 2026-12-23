import type { TranslateFn } from '@open-mercato/shared/lib/i18n/context'
import { apiCallOrThrow, readApiResultOrThrow } from '@open-mercato/ui/backend/utils/apiCall'

type Answer = { id?: string | null; entityId?: string | null; orderId?: string | null; warning?: string | null }

export async function send(method: 'POST' | 'PUT', url: string, body: Record<string, unknown>): Promise<Answer> {
  const { result } = await apiCallOrThrow<Answer>(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return result ?? {}
}

/** Makes a record, and gives back its id. For a record whose id you don't need, use `send`: not every answer has one. */
export async function create(url: string, body: Record<string, unknown>): Promise<string> {
  const answer = await send('POST', url, body)
  const id = answer.orderId ?? answer.entityId ?? answer.id
  if (!id) throw new Error(`[internal] ${url} gave no id`)
  return id
}

/** Changes the record when it is already there. Trying again after a mistake doesn't make a second one. */
export async function createOrChange(url: string, id: string | undefined, body: Record<string, unknown>): Promise<string> {
  if (!id) return create(url, body)
  await send('PUT', url, { ...body, id })
  return id
}

/** What to tell someone when a save fails. Our own notes for developers stay out of sight. */
export const messageOf = (error: unknown, t: TranslateFn): string =>
  error instanceof Error && error.message && !error.message.startsWith('[internal]') ? error.message : t('app.errors.failed', 'Something went wrong. Please try again.')

/** The id of a status by its fixed name, or undefined when a company removed it. */
export async function statusId(kind: 'order' | 'shipment', value: string): Promise<string | undefined> {
  const { items } = await readApiResultOrThrow<{ items: Array<{ id: string; value: string }> }>(`/api/sales/${kind}-statuses?page=1&pageSize=100`)
  return items.find((item) => item.value === value)?.id
}

/** A short code from a name, for example OAK-DESK. Names in other alphabets give an empty text. */
export const codeFrom = (name: string): string =>
  name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24).replace(/-$/, '')

export const randomCode = (): string => Array.from(crypto.getRandomValues(new Uint8Array(4)), (byte) => (byte % 36).toString(36)).join('').toUpperCase()

/** What someone typed into a number field, or null when it isn't a number. Both 12.50 and 12,50 work. */
export function numberFrom(value: unknown): number | null {
  const text = String(value ?? '').trim().replace(',', '.')
  if (!text) return null
  const number = Number(text)
  return Number.isFinite(number) ? number : null
}

export const textFrom = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')
