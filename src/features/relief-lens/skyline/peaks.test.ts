import { describe, expect, it, vi } from 'vitest'
import { SharedRequestCache } from '@/lib/sharedRequestCache'
import { parsePeaks, peaksBox, readPeaks } from './peaks'

// Columns and rows as the service sends them, less the link columns.
const CSV = `\uFEFFid,name,status.code,concise.code,generic.code,location,latitude,longitude
JAGUZ,Francis Peak,official,MTN,2703,"Peace River Land District",53.979722,-120.078056
JBSWU,Mount Robson,official,MTN,2743,"Cariboo, Land District",53.1105556,-119.1566667
JBSWU,Mount Robson,official,MTN,2743,"Cariboo, Land District",53.1105556,-119.1566667
JXXXX,Robson Mountain,previouslyOfficial,MTN,2701,"Cariboo Land District",53.1105556,-119.1566667
JYYYY,Rainbow Range,official,MTN,2700,"Cariboo Land District",53.15,-119.2
JZZZZ,Nowhere Hill,official,MTN,2705,"Cariboo Land District",,
`
const ROBSON: [number, number] = [-119.1753, 53.0786]
const answer = (text = CSV, status = 200) => ({ ok: status < 400, status, text: async () => text })
const fresh = () => new SharedRequestCache<ReturnType<typeof parsePeaks>>({ maxEntries: 4 })

describe('named summits', () => {
  it('keeps official single tops, once each', () => {
    expect(parsePeaks(CSV)).toEqual([
      { name: 'Francis Peak', lng: -120.078056, lat: 53.979722 },
      { name: 'Mount Robson', lng: -119.1566667, lat: 53.1105556 },
    ])
    expect(parsePeaks('')).toEqual([])
    expect(() => parsePeaks('<html>,sorry\n')).toThrow(/changed shape/)
  })

  it('asks for a box holding the whole circle, the same one after a small move', () => {
    const [west, south, east, north] = peaksBox(ROBSON, 100_000)
    // 100 km is 0.899° of latitude, and 1.52° of longitude at the circle's north edge.
    expect(south).toBeLessThanOrEqual(53.0786 - 0.899)
    expect(north).toBeGreaterThanOrEqual(53.0786 + 0.898)
    expect(west).toBeLessThanOrEqual(-119.1753 - 1.52)
    expect(east).toBeGreaterThanOrEqual(-119.1753 + 1.52)
    expect(peaksBox([-119.1743, 53.0796], 100_000)).toEqual([west, south, east, north])
  })

  it('returns those within range and asks once', async () => {
    const cache = fresh()
    const fetch = vi.fn(async (_url: string) => answer())
    const near = { center: ROBSON, radiusMeters: 20_000, fetch, cache }
    expect((await readPeaks(near)).map((peak) => peak.name)).toEqual(['Mount Robson'])
    await readPeaks(near)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch.mock.calls[0][0]).toContain('concise=MTN')
  })

  it('gives up after its time and does not keep the failure', async () => {
    const cache = fresh()
    const silent = (_url: string, { signal }: { signal: AbortSignal }) =>
      new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))))
    const ask = { center: ROBSON, radiusMeters: 20_000, timeoutMs: 20, cache }
    await expect(readPeaks({ ...ask, fetch: silent })).rejects.toThrow(/too long/)
    await expect(readPeaks({ ...ask, fetch: async () => answer('', 503) })).rejects.toThrow(/503/)
    expect(await readPeaks({ ...ask, fetch: async () => answer() })).toHaveLength(1)
  })
})
