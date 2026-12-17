import { describe, expect, it } from 'vitest'
import { settledValue, testRegistry } from '@/lib/state/testing'
import { CROSSING_ANSWERS, CROSSING_POINT, crossingService } from '../crossingContextFixture'
import { crossingContextReadAtom } from './crossingContext'

describe('the crossing read', () => {
  it('reads through the Fetch service, one read per request', async () => {
    const asked: string[] = []
    const registry = testRegistry({
      fetch: async (url, init) => {
        const service = crossingService(url, typeof init?.body === 'string' ? init.body : undefined)
        asked.push(service)
        return new Response(JSON.stringify(CROSSING_ANSWERS[service] ?? {}))
      },
    })
    const request = { point: CROSSING_POINT, blueLineKey: 356339599, measureM: 300, streamOrder: 7, edgeType: 1000 }
    expect(crossingContextReadAtom(request)).toBe(crossingContextReadAtom({ ...request }))
    const result = await settledValue(registry, crossingContextReadAtom(request))
    expect(result).toMatchObject({ watershed: { areaHa: 120.17 }, suggestion: { kind: 'bridge' } })
    expect(asked.sort()).toEqual(['mot', 'pscis', 'rail', 'road-atlas', 'slope', 'watershed'])
  })
})
