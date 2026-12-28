import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultSources } from './builder'
import { DRAFT_STORAGE_KEY, readSavedBuilder, saveBuilder } from './draftStorage'

const store = new Map<string, string>()
beforeEach(() => {
  store.clear()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
  })
})
const save = (value: object) => store.set(DRAFT_STORAGE_KEY, JSON.stringify({ locations: [], ...value }))
const oldDefault = { verified: true, nativeLand: false, cad: false, treaty: false, reserve: false, local: false }

describe('readSavedBuilder', () => {
  it('gives an untouched first-version save today’s sources', () => {
    save({ version: 1, enabledSources: oldDefault })
    expect(readSavedBuilder()?.enabledSources).toEqual(defaultSources)
  })

  it('keeps the sources a person chose', () => {
    save({ version: 1, enabledSources: { ...oldDefault, treaty: true } })
    expect(readSavedBuilder()?.enabledSources).toMatchObject({ treaty: true, nativeLand: false })
    save({ version: 2, enabledSources: { ...defaultSources, published: false } })
    expect(readSavedBuilder()?.enabledSources.published).toBe(false)
  })

  it('brings authored words back exactly, with web links only', () => {
    save({
      version: 2,
      authored: {
        text: 'My own words.',
        context: 'x',
        sources: [
          { title: 'Good', url: 'https://example.org/' },
          { title: 'Bad', url: 'javascript:alert(1)' },
        ],
      },
    })
    const saved = readSavedBuilder()!
    expect(saved.authored?.text).toBe('My own words.')
    expect(saved.authored?.sources).toEqual([{ title: 'Good', url: 'https://example.org/' }])
    saveBuilder(saved)
    expect(readSavedBuilder()).toEqual(saved)
  })

  it('ignores a save it cannot read', () => {
    store.set(DRAFT_STORAGE_KEY, '{')
    expect(readSavedBuilder()).toBeNull()
    save({ version: 9 })
    expect(readSavedBuilder()).toBeNull()
  })
})
