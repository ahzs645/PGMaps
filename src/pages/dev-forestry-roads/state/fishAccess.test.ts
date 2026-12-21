import { describe, expect, it } from 'vitest'
import { settledValue, testRegistry } from '@/lib/state/testing'
import { LIVE_SEGMENT } from '../fishAccessFixture'
import { fishAccessReadAtom } from './fishAccess'

describe('the fish-access read', () => {
  it('reads through the Fetch service, one read per request', async () => {
    const asked: string[] = []
    const registry = testRegistry({
      fetch: async (url) => {
        asked.push(url)
        return url.includes('bcfishpass')
          ? new Response(JSON.stringify({ features: [LIVE_SEGMENT] }))
          : new Response('{}', { status: 503 })
      },
    })
    const request = { point: [-122.7832, 53.9266] as [number, number], blueLineKey: 356339599, fallback: null }
    expect(fishAccessReadAtom(request)).toBe(fishAccessReadAtom({ ...request }))
    const result = await settledValue(registry, fishAccessReadAtom(request))
    expect(result).toMatchObject({ reading: { source: 'bcfishpass' }, widthError: 'The FWA API answered 503.' })
    expect(asked).toHaveLength(2)
  })
})
