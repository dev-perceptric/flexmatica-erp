import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals'
import { renderToString } from 'react-dom/server'
import { useT, type Dict } from '@open-mercato/shared/lib/i18n/context'
import { DictionaryProvider } from '@/components/DictionaryProvider'
import { dictionaryHref } from '../dictionary-store'
import { publishDictionary } from '../publish-dictionary'

const mockLoadDictionary = jest.fn<(locale: string) => Promise<Dict>>()

jest.mock('@/bootstrap-api', () => ({ bootstrap: () => undefined }))
jest.mock('@/lib/i18n/register-dictionary-loader', () => ({}))
jest.mock('@open-mercato/shared/lib/i18n/server', () => ({ loadDictionary: (locale: string) => mockLoadDictionary(locale) }))

describe('dictionary version', () => {
  it('depends on the texts and the language, not on their order', () => {
    const version = publishDictionary('en', { a: 'One', b: 'Two' })
    expect(publishDictionary('en', { b: 'Two', a: 'One' })).toBe(version)
    expect(publishDictionary('en', { a: 'One', b: 'Three' })).not.toBe(version)
    expect(publishDictionary('de', { a: 'One', b: 'Two' })).not.toBe(version)
  })
})

describe('server render', () => {
  function Greeting() {
    return <p>{useT()('greeting')}</p>
  }

  it('shows the published texts', () => {
    const version = publishDictionary('de', { greeting: 'Guten Tag' })
    expect(renderToString(
      <DictionaryProvider locale="de" dictionaryVersion={version} localeLocked={false} supportedLocales={['en', 'de']}><Greeting /></DictionaryProvider>,
    )).toContain('Guten Tag')
  })
})

describe('dictionary route', () => {
  async function get(locale: string, version: string) {
    const { GET } = await import('@/app/api/i18n/dictionaries/[locale]/[version]/route')
    return GET(new Request(`http://localhost${dictionaryHref(locale, version)}`), { params: Promise.resolve({ locale, version }) })
  }

  beforeEach(() => { mockLoadDictionary.mockReset().mockResolvedValue({ a: 'One' }) })

  it('lets browsers keep the current version for good', async () => {
    const response = await get('en', publishDictionary('en', { a: 'One' }))
    expect(response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    expect(await response.json()).toEqual({ a: 'One' })
  })

  it('answers for another version without letting browsers keep it', async () => {
    const response = await get('en', 'en-from-another-release')
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
  })

  it('loads nothing for a language that the app does not have', async () => {
    const response = await get('xx', 'xx-1')
    expect(response.status).toBe(404)
    expect(mockLoadDictionary).not.toHaveBeenCalled()
  })
})

describe('browser download', () => {
  const realFetch = globalThis.fetch
  const mockFetch = jest.fn<typeof fetch>()

  beforeEach(() => {
    jest.useFakeTimers()
    jest.resetModules()
    mockFetch.mockReset()
    globalThis.fetch = mockFetch
  })

  afterEach(() => {
    jest.useRealTimers()
    globalThis.fetch = realFetch
  })

  it('downloads each version once', async () => {
    const { loadClientDictionary } = await import('../client-dictionary')
    mockFetch.mockImplementation(async () => Response.json({ a: 'One' }))
    expect(loadClientDictionary('en', 'en-1')).toBe(loadClientDictionary('en', 'en-1'))
    expect(await loadClientDictionary('en', 'en-1')).toEqual({ a: 'One' })
    expect(mockFetch).toHaveBeenCalledTimes(1)
    expect(mockFetch).toHaveBeenCalledWith('/api/i18n/dictionaries/en/en-1')
  })

  it('tries again after a failure', async () => {
    const { loadClientDictionary } = await import('../client-dictionary')
    mockFetch.mockRejectedValueOnce(new Error('offline')).mockImplementation(async () => Response.json({ a: 'One' }))
    const pending = loadClientDictionary('en', 'en-1')
    await jest.runAllTimersAsync()
    expect(await pending).toEqual({ a: 'One' })
  })

  it('gives an empty dictionary when every try fails, so the page still starts', async () => {
    const { loadClientDictionary } = await import('../client-dictionary')
    const logged = jest.spyOn(console, 'error').mockImplementation(() => undefined)
    mockFetch.mockImplementation(async () => new Response(null, { status: 500 }))
    const pending = loadClientDictionary('en', 'en-1')
    await jest.runAllTimersAsync()
    expect(await pending).toEqual({})
    expect(mockFetch).toHaveBeenCalledTimes(3)
    logged.mockRestore()
  })
})
