import { afterEach, describe, expect, it, vi } from 'vitest'
import { AddressInputError, findLocations } from './geocode'

const feature = (fullAddress: string, matchPrecision = 'CIVIC_NUMBER') => ({
  geometry: { coordinates: [-119.4947, 49.886] },
  properties: { fullAddress, matchPrecision, score: 90 },
})
const answer = (...features: unknown[]) => {
  const fetcher = vi.fn(async () => new Response(JSON.stringify({ features })))
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}
afterEach(() => vi.unstubAllGlobals())

describe('findLocations', () => {
  it('offers every distinct match, best first', async () => {
    answer(feature('1 Main St, Kelowna, BC'), feature('1 Main St, Kelowna, BC'), feature('1 Main St, Vernon, BC'))
    const found = await findLocations('1 Main St')
    expect(found.map((item) => item.fullAddress)).toEqual(['1 Main St, Kelowna, BC', '1 Main St, Vernon, BC'])
  })

  it('treats a match on the whole province as nothing found', async () => {
    answer(feature('BC', 'PROVINCE'))
    expect(await findLocations('nowhere at all')).toEqual([])
  })

  it('reads typed coordinates without asking the geocoder', async () => {
    const fetcher = answer()
    const [place] = await findLocations('53.8925, -122.8145')
    expect([place.latitude, place.longitude, place.matchPrecision]).toEqual([53.8925, -122.8145, 'COORDINATE'])
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('explains coordinates that cannot be right', async () => {
    const fetcher = answer()
    await expect(findLocations('153.8925, -222.8145')).rejects.toBeInstanceOf(AddressInputError)
    expect(fetcher).not.toHaveBeenCalled()
  })
})
