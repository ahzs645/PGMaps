import { describe, expect, it } from 'vitest'
import { settled, settledValue, testRegistry } from '@/lib/state/testing'
import { RESTAURANT_SOURCE_PATHS } from '../restaurantData'
import { keptRestaurantsAtom, restaurantReadAtom } from './restaurants'

const record = (name: string) => ({
  name,
  facility_type: 'Restaurant',
  latitude: 53.9,
  longitude: -122.7,
  inspections: [{ date: '2024-01-02', violations: [{ code: '306', description: 'Critical' }] }],
})

const answer = (body: unknown, ok = true, status = 200) => ({ ok, status, json: async () => body })

describe('the restaurant read atom', () => {
  it('reads the four files through the registry’s fetch and merges them', async () => {
    const asked: string[] = []
    const registry = testRegistry({
      fetch: async (url) => {
        asked.push(url)
        if (url === RESTAURANT_SOURCE_PATHS.restaurants) return answer([record('A'), record('B')])
        if (url === RESTAURANT_SOURCE_PATHS.classifications) return answer({ A: 'Coffee Shop' })
        if (url === RESTAURANT_SOURCE_PATHS.locationOverrides) return answer({ B: { latitude: 54, longitude: -123 } })
        return answer({}, false, 404)
      },
    })
    const restaurants = await settledValue(registry, restaurantReadAtom)
    expect(asked.sort()).toEqual(Object.values(RESTAURANT_SOURCE_PATHS).sort())
    expect(restaurants.map((r) => r.establishment_type)).toEqual(['Coffee Shop', 'Restaurant'])
    expect(restaurants[1].latitude).toBe(54)
    // The junk "Critical" title is backfilled with the code's rule text, as before.
    expect(restaurants[0].inspections?.[0].violations?.[0].description).not.toBe('Critical')
    expect(registry.get(keptRestaurantsAtom)).toBe(restaurants)
  })

  it('fails with the status when the records file does not answer, keeping nothing', async () => {
    const registry = testRegistry({ fetch: async () => answer(null, false, 503) })
    const result = await settled(registry, restaurantReadAtom)
    expect(result._tag).toBe('Failure')
    if (result._tag === 'Failure') expect(String(result.cause)).toContain('Failed to load data: 503')
    expect(registry.get(keptRestaurantsAtom)).toEqual([])
  })

  it('reads once for the registry’s life, however often it is read', async () => {
    let reads = 0
    const registry = testRegistry({
      fetch: async (url) => {
        if (url === RESTAURANT_SOURCE_PATHS.restaurants) reads += 1
        return answer(url === RESTAURANT_SOURCE_PATHS.restaurants ? [record('A')] : {})
      },
    })
    await settledValue(registry, restaurantReadAtom)
    await settledValue(registry, restaurantReadAtom)
    expect(reads).toBe(1)
  })

  it('aborts a read still going when the registry goes', async () => {
    const signals: AbortSignal[] = []
    const registry = testRegistry({
      fetch: (_url, init) => {
        const signal = init?.signal as AbortSignal
        signals.push(signal)
        return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
      },
    })
    registry.mount(restaurantReadAtom)
    await new Promise((r) => setTimeout(r, 1))
    registry.dispose()
    expect(signals.length).toBe(4)
    expect(signals.every((s) => s.aborted)).toBe(true)
  })
})
