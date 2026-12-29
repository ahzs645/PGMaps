import { afterEach, describe, expect, it, vi } from 'vitest'
import { AddressInputError, certainMatch, findLocations, isPoorMatch, recordedSites } from './geocode'

const feature = (fullAddress: string, matchPrecision = 'CIVIC_NUMBER', score = 90) => ({
  geometry: { coordinates: [-119.4947, 49.886] },
  properties: { fullAddress, matchPrecision, score },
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

  it('takes a plain answer and asks about the rest', async () => {
    const sure = async (typed: string, ...features: unknown[]) => {
      answer(...features)
      return certainMatch(typed, await findLocations(typed))?.fullAddress ?? null
    }
    const main = feature('1 Main St, Kelowna, BC', 'CIVIC_NUMBER', 99)
    expect(await sure('1 Main St, Kelowna', main, feature('Main St, Kelowna, BC', 'STREET', 76))).toBe(
      '1 Main St, Kelowna, BC',
    )
    // The same address in two towns, and a street that only resembles what was typed.
    expect(await sure('1 Main St', main, feature('1 Main St, Vernon, BC', 'CIVIC_NUMBER', 99))).toBeNull()
    expect(await sure('Main Street', feature('Main St, Kelowna, BC', 'STREET', 95))).toBeNull()
    // The geocoder scores a town's bare name low, and may list a road first.
    expect(
      await sure('Nelson', feature('Nelson Bridge, Sayward, BC', 'STREET', 67), feature('Nelson, BC', 'LOCALITY', 67)),
    ).toBe('Nelson, BC')
  })

  it('knows the halls and campuses on record by name', async () => {
    expect(recordedSites('Kelowna City Hall')[0].fullAddress).toBe('City Hall, City of Kelowna')
    expect(certainMatch('UNBC', recordedSites('UNBC'))).toBeNull()
    expect(recordedSites('UNBC Quesnel')).toHaveLength(1)
    expect(certainMatch('UNBC Quesnel', recordedSites('UNBC Quesnel'))).toBeNull()
    expect(recordedSites('100 Main Street')).toEqual([])
    answer(feature('Hall in Nelson, BC', 'LOCALITY', 55))
    const found = await findLocations('Kelowna City Hall')
    expect(certainMatch('Kelowna City Hall', found)?.fullAddress).toBe('City Hall, City of Kelowna')
    expect(isPoorMatch('Kelowna City Hall', found.at(-1)!)).toBe(true)
  })
})
