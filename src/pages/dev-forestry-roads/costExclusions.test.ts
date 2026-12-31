import { describe, expect, it } from 'vitest'
import { analyzeRoad, distance, offsetCoordinate } from './engine'
import { costExclusions } from './costReadiness'
import { roadSummaryMetrics } from './roadSummaryMetrics'
import { DEFAULT_ROAD_SETTINGS, DEFAULT_TEMPLATE, DEMO_ORIGIN } from './terrain'
import type { Alignment, RoadAnalysis } from './types'

const road: Alignment = {
  id: 'exclusions-road',
  name: 'Exclusions road',
  color: '#16817a',
  points: [
    { id: 'start', coordinate: DEMO_ORIGIN, radiusM: 0 },
    { id: 'end', coordinate: offsetCoordinate(DEMO_ORIGIN, 0, 200), radiusM: 0 },
  ],
  vertical: [
    { id: 'start', chainage: 0, elevation: 1000, curveLength: 0 },
    { id: 'end', chainage: 200, elevation: 1010, curveLength: 0 },
  ],
  template: DEFAULT_TEMPLATE,
  overrides: [],
}

const slope = { elevationAt: (lng: number, lat: number) => 1000 + 0.06 * distance(DEMO_ORIGIN, [lng, lat]) }

const summaryNote = (analysis: RoadAnalysis, exclusions: string[]) =>
  roadSummaryMetrics({
    analysis,
    alignment: road,
    settings: DEFAULT_ROAD_SETTINGS,
    groundOnly: false,
    preview: null,
    record: undefined,
    recordCurrent: false,
    unpriced: 0,
    exclusions,
    incomplete: [],
    costOpen: false,
    onCost: () => {},
    onIncomplete: () => {},
  }).find((metric) => metric.key === 'cost')!.note

describe('what the headline estimate leaves out', () => {
  it('names an unallocated haul and nothing it cannot name', () => {
    const analysis = analyzeRoad(road, slope, DEFAULT_ROAD_SETTINGS)
    const { phrases } = costExclusions(analysis, road, DEFAULT_ROAD_SETTINGS)
    expect(phrases).toContain('haul not allocated')
    expect(phrases.some((phrase) => phrase.includes('without complete sections'))).toBe(false)
  })

  it('names the length without complete sections where terrain is missing', () => {
    const gappy = {
      elevationAt: (lng: number, lat: number) => {
        const d = distance(DEMO_ORIGIN, [lng, lat])
        return d > 120 && d < 160 ? Number.NaN : 1000 + 0.06 * d
      },
    }
    const analysis = analyzeRoad(road, gappy, DEFAULT_ROAD_SETTINGS)
    expect(analysis.completeLength).toBeLessThan(analysis.length)
    const { phrases } = costExclusions(analysis, road, DEFAULT_ROAD_SETTINGS)
    expect(phrases.some((phrase) => /^\d[\d,]* m without complete sections$/.test(phrase))).toBe(true)
  })

  it('counts unpriced work from the same list as Review', () => {
    const settings = { ...DEFAULT_ROAD_SETTINGS, clearingRate: 0, surfacingRate: 0 }
    const analysis = analyzeRoad(road, slope, settings)
    const { unpriced, phrases } = costExclusions(analysis, road, settings)
    expect(unpriced.map((item) => item.rowId)).toEqual(expect.arrayContaining(['clearing', 'surfacing']))
    expect(phrases).toContain(`${unpriced.length} other items unpriced`)
  })

  it('says nothing about a road that was not calculated', () => {
    const analysis = analyzeRoad(road, slope, DEFAULT_ROAD_SETTINGS)
    expect(costExclusions({ ...analysis, stations: [] }, road, DEFAULT_ROAD_SETTINGS).phrases).toEqual([])
  })

  it('puts the list beside the summary total, and the rates back when there is none', () => {
    const analysis = analyzeRoad(road, slope, DEFAULT_ROAD_SETTINGS)
    expect(summaryNote(analysis, ['haul not allocated', '2 culverts unpriced'])).toBe(
      'Leaves out: haul not allocated · 2 culverts unpriced',
    )
    expect(summaryNote(analysis, [])).toMatch(/^Cut \$/)
  })
})
