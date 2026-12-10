import { describe, expect, it } from 'vitest'
import { testRegistry } from '@/lib/state/testing'
import { DEFAULT_ROAD_COLOURING } from '../roadColouring'
import { EMPTY_PREFERENCES } from '../costPlaces/costPreferences'
import {
  COST_PREFERENCES_KEY,
  costPreferencesAtom,
  IMPORT_MAPPINGS_KEY,
  preferenceStorageAtom,
  ROAD_COLOURING_KEY,
  roadColouringAtom,
  savedMappingsAtom,
  type PreferenceStorage,
} from './preferences'

/** `localStorage` as a map, recording every write; `refuse` makes it throw as a private window does. */
function fakeStorage(entries: Record<string, string> = {}, refuse = false) {
  const kept = new Map(Object.entries(entries))
  const writes: string[] = []
  const storage: PreferenceStorage = {
    read: (key) => kept.get(key) ?? null,
    write: (key, text) => {
      if (refuse) throw Error('QuotaExceededError')
      writes.push(key)
      kept.set(key, text)
    },
    remove: (key) => void kept.delete(key),
  }
  return { storage, kept, writes }
}

const registryWith = (storage: PreferenceStorage) => testRegistry({ initialValues: [[preferenceStorageAtom, storage]] })

describe('road designer preferences', () => {
  it('reads the road colouring from its key, and the legacy keys only when it is missing', () => {
    expect(registryWith(fakeStorage().storage).get(roadColouringAtom)).toEqual(DEFAULT_ROAD_COLOURING)
    expect(registryWith(fakeStorage({ 'pgmaps-road-colour-by': 'cost' }).storage).get(roadColouringAtom).mode).toBe(
      'cost',
    )
    expect(registryWith(fakeStorage({ 'pgmaps-road-grade-colours': 'on' }).storage).get(roadColouringAtom).mode).toBe(
      'grade',
    )
    const stored = { ...DEFAULT_ROAD_COLOURING, mode: 'grade' as const }
    const both = fakeStorage({ [ROAD_COLOURING_KEY]: JSON.stringify(stored), 'pgmaps-road-colour-by': 'cost' })
    expect(registryWith(both.storage).get(roadColouringAtom)).toEqual(stored)
  })

  it('keeps a road colouring under the same key and format, and writes nothing for the same value', () => {
    const { storage, kept, writes } = fakeStorage()
    const registry = registryWith(storage)
    const next = { ...registry.get(roadColouringAtom), mode: 'cost' as const }
    registry.set(roadColouringAtom, next)
    expect(kept.get(ROAD_COLOURING_KEY)).toBe(JSON.stringify(next))
    registry.set(roadColouringAtom, registry.get(roadColouringAtom))
    expect(writes).toEqual([ROAD_COLOURING_KEY])
    // A later visit (a new registry) reads it back.
    expect(registryWith(storage).get(roadColouringAtom)).toEqual(next)
  })

  it('keeps a value for the visit when storage refuses', () => {
    const { storage } = fakeStorage({}, true)
    const registry = registryWith(storage)
    const next = { ...EMPTY_PREFERENCES, preferredKinds: ['tender' as never] }
    registry.set(costPreferencesAtom, next)
    expect(registry.get(costPreferencesAtom)).toBe(next)
  })

  it('reads unreadable storage as the defaults', () => {
    const { storage } = fakeStorage({
      [ROAD_COLOURING_KEY]: '{not json',
      [COST_PREFERENCES_KEY]: '{not json',
      [IMPORT_MAPPINGS_KEY]: '{not json',
    })
    const registry = registryWith(storage)
    expect(registry.get(roadColouringAtom)).toEqual(DEFAULT_ROAD_COLOURING)
    expect(registry.get(costPreferencesAtom)).toEqual(EMPTY_PREFERENCES)
    expect(registry.get(savedMappingsAtom)).toEqual([])
  })

  it('keeps the saved import mappings as a list under their key', () => {
    const { storage, kept } = fakeStorage()
    const registry = registryWith(storage)
    registry.set(savedMappingsAtom, [])
    expect(kept.get(IMPORT_MAPPINGS_KEY)).toBe('[]')
  })

  it('keeps nothing in a registry given no storage', () => {
    const registry = testRegistry()
    const next = { ...DEFAULT_ROAD_COLOURING, mode: 'cost' as const }
    registry.set(roadColouringAtom, next)
    expect(registry.get(roadColouringAtom)).toEqual(next)
    expect(testRegistry().get(roadColouringAtom)).toEqual(DEFAULT_ROAD_COLOURING)
  })
})
