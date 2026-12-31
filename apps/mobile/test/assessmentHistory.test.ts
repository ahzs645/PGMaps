import { afterEach, expect, it, vi } from 'vitest'
import { assessmentAverages, assessmentAt, assessmentHistory, assessmentYears } from '@/lib/mapApps/assessmentHistory'
import { featureDetails, resultSubtitle } from '@/lib/mapApps/featureDetails'
import { mapColours } from '@/lib/mapApps/colours'
import { readDataset } from '../src/maps/datasets'

afterEach(() => vi.unstubAllGlobals())
it('reads parcel history, charts only reported years and applies the same year to the map', async () => {
  const features = [[100000, 350000], [300000], undefined].map((hist, i) => ({
    type: 'Feature',
    properties: { address: 'Parcel ' + i, val: 980000, hist },
    geometry: { type: 'Point', coordinates: [-122, 54] },
  }))
  vi.stubGlobal('fetch', async () => Response.json({ type: 'FeatureCollection', features }))
  const { places } = await readDataset('assessment', new AbortController().signal)
  expect(places).toHaveLength(3)
  const series = assessmentAverages(places, (p) => p.facts?.assessmentHistory)
  expect(series).toEqual([
    { year: 2017, count: 2, average: 200000 },
    { year: 2018, count: 1, average: 350000 },
  ])
  const scale = mapColours('assessment', places, { kind: 'assessment', year: 2018 })
  expect(scale.period).toBe('2018')
  const measurement = scale.title + ' · ' + scale.describe(places[0])
  expect(measurement).toContain('2018')
  const details = featureDetails('assessment', places[0], undefined, measurement)
  expect(details.primary).toEqual([measurement])
  expect(details.more).toContain('Current Assessed · $980,000')
  expect(resultSubtitle('assessment', places[0], undefined, measurement)).toContain('$350,000')
  expect(places.map((p) => scale.measurement?.(p))).toEqual([350000, 980000, 980000])
  expect(scale.describe(places[1])).toContain('current value')
  expect(scale.keys[0].color).not.toBe(scale.keys[1].color)
})
it('does not invent a value for a missing or invalid series', () => {
  expect(assessmentHistory([1, null])).toBeUndefined()
  expect(assessmentHistory([])).toBeUndefined()
  expect(assessmentHistory([0, 3000])).toEqual([0, 3000])
  expect(assessmentYears(10).at(-1)).toBe(2026)
  expect(assessmentAt([1], 2018)).toBeUndefined()
  expect(assessmentAt([0], 2017)).toBe(0)
})
