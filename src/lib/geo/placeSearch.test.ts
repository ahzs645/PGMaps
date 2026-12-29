import { describe, expect, it, vi } from 'vitest'
import { placeZoom, readTypedPlace, searchBcPlaces } from './placeSearch'

const signal = new AbortController().signal
const answer = (features: unknown) => async () => ({ ok: true, status: 200, json: async () => ({ features }) })

describe('readTypedPlace', () => {
  it('reads a latitude and longitude however it is written', () => {
    for (const text of ['53.9171, -122.7497', '53.9171 -122.7497', 'N53.9171 W122.7497', '53.9171°N, 122.7497°W']) {
      const typed = readTypedPlace(text)
      expect(typed.kind, text).toBe('point')
      if (typed.kind !== 'point') continue
      expect(typed.place.lat).toBeCloseTo(53.9171, 6)
      expect(typed.place.lng).toBeCloseTo(-122.7497, 6)
    }
  })

  it('reads a BC UTM point', () => {
    for (const text of ['10 516437 5974032', '10U 516437 5974032', 'UTM zone 10: 516,437 5,974,032']) {
      const typed = readTypedPlace(text)
      expect(typed.kind, text).toBe('point')
      if (typed.kind !== 'point') continue
      expect(typed.place.lat).toBeCloseTo(53.915, 1)
      expect(typed.place.lng).toBeCloseTo(-122.75, 1)
    }
  })

  it('says what is wrong with a coordinate rather than looking it up', () => {
    const typed = readTypedPlace('53.9171, 122.7497')
    expect(typed.kind).toBe('wrong')
    if (typed.kind === 'wrong') expect(typed.reason).toContain('-122.7497')
  })

  it('leaves addresses and names to the geocoder', () => {
    for (const text of ['1100 Patricia Blvd', 'Barkerville', '1100', '10 Mile Lake', '100 Mile House'])
      expect(readTypedPlace(text).kind, text).toBe('name')
  })
})

describe('searchBcPlaces', () => {
  it('returns named places and skips malformed ones and the whole province', async () => {
    const places = await searchBcPlaces(
      'x',
      answer([
        {
          geometry: { coordinates: [-122.75, 53.92] },
          properties: { fullAddress: 'Prince George, BC', matchPrecision: 'LOCALITY' },
        },
        { geometry: { coordinates: ['a', 1] }, properties: { fullAddress: 'Bad' } },
        { geometry: { coordinates: [-125, 54] }, properties: { fullAddress: 'BC', matchPrecision: 'PROVINCE' } },
      ]),
      signal,
    )
    expect(places.map((place) => place.name)).toEqual(['Prince George, BC'])
    expect(placeZoom(places[0])).toBe(12.5)
  })

  it('says so when the service does not answer', async () => {
    const down = vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) }))
    await expect(searchBcPlaces('x', down, signal)).rejects.toThrow('did not answer')
    expect(down).toHaveBeenCalledOnce()
  })
})
