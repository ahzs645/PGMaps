import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  HABITAT_SEGMENT_PROPERTIES,
  habitatOf,
  lineAbove,
  parseHabitatSegments,
  parseUpstreamTrace,
  summarizeUpstream,
  upstreamPieces,
  type SpeciesHabitat,
} from './upstreamHabitat'

/**
 * What the public FWA API answered on 20 December 2026 above two PSCIS crossings New Graph's Fraser
 * 2025 report assessed (`fixtures/upstream-*.json`, columns of the answers' properties, geometry
 * dropped), checked against the numbers the report printed from bcfishpass's `crossings_vw`
 * (`fish_passage_fraser_2025_reporting/data/bcfishpass_crossings_vw.parquet`, bcfishpass model 122).
 */
type Columns = { columns: string[]; rows: unknown[][] }
function load(id: string) {
  const raw = JSON.parse(readFileSync(new URL(`./fixtures/upstream-${id}.json`, import.meta.url), 'utf8')) as {
    trace: Columns
    bcfishpass: Columns
  }
  const asFeatures = ({ columns, rows }: Columns) => ({
    type: 'FeatureCollection',
    features: rows.map((r) => ({
      type: 'Feature',
      geometry: null,
      properties: Object.fromEntries(columns.map((c, i) => [c, r[i]])),
    })),
  })
  const trace = parseUpstreamTrace(asFeatures(raw.trace))
  const segments = parseHabitatSegments(asFeatures(raw.bcfishpass))
  const pieces = upstreamPieces(trace, segments)
  return { trace, segments, pieces, columns: raw.bcfishpass.columns }
}

/** The report prints km to two places: within half of its last place. */
const printed = (km: number) => ({
  asymmetricMatch: (v: unknown) => typeof v === 'number' && Math.abs(v - km) <= 0.0051,
  toString: () => `printed(${km})`,
  toAsymmetricMatcher: () => `printed(${km})`,
})
const species = (s: { species: SpeciesHabitat[] }, key: string) => s.species.find((x) => x.key === key)!

describe('habitat upstream of PSCIS 196332 (South Yuzkli Creek, WILL)', () => {
  const { trace, pieces, columns } = load('196332')
  const s = summarizeUpstream(pieces, {
    crossingId: '196332',
    startFeatureId: trace[0].linearFeatureId,
    traceLengthM: trace.reduce((m, t) => m + t.lengthM, 0),
  })

  it('asks streams_vw for every column the fixture holds', () => {
    expect([...columns].sort()).toEqual([...HABITAT_SEGMENT_PROPERTIES].sort())
  })

  it('reproduces the network totals and gradient classes the report printed', () => {
    expect(s.totalNetworkKm).toEqual(printed(6.1))
    expect(s.totalStreamKm).toEqual(printed(5.93))
    expect(s.belowBarriers.networkKm).toEqual(printed(4.65))
    expect(s.belowBarriers.streamKm).toEqual(printed(4.62))
    expect(s.slopeClassesKm).toEqual({
      '03_waterbodies': printed(0.12),
      '03': printed(0.56),
      '05': printed(1.65),
      '08': printed(0.54),
      '15': printed(2.93),
      '22': printed(0.31),
      '30': 0,
    })
    expect(s.barriersUpstream).toHaveLength(5)
    expect(s.unmatchedKm).toBe(0)
  })

  it('reproduces access and habitat by species', () => {
    expect(species(s, 'bt')).toMatchObject({ networkKm: printed(6.1), streamKm: printed(5.93) })
    expect(species(s, 'bt').belowBarriers.networkKm).toEqual(printed(4.65))
    expect(species(s, 'bt').rearingKm).toBeCloseTo(2.774001, 3)
    expect(species(s, 'bt').spawningRearingKm).toBeCloseTo(2.774001, 3)
    expect(species(s, 'bt').belowBarriers.rearingKm).toEqual(printed(2.77))
    expect(species(s, 'co')).toMatchObject({ networkKm: printed(3.03), spawningKm: 0, rearingKm: 0 })
    expect(species(s, 'co').belowBarriers.networkKm).toEqual(printed(3.03))
    // Steelhead and westslope cutthroat are not modelled in the Willow group (bcfishpass's -9).
    expect(species(s, 'st')).toMatchObject({ modelled: false, networkKm: 0 })
    expect(species(s, 'wct').modelled).toBe(false)
  })
})

describe('habitat upstream of PSCIS 126158 (WILL)', () => {
  const { trace, pieces } = load('126158')
  const s = summarizeUpstream(pieces, { crossingId: '126158', startFeatureId: trace[0].linearFeatureId })

  it('reproduces the network totals and gradient classes the report printed', () => {
    expect(s.totalNetworkKm).toEqual(printed(20.07))
    expect(s.totalStreamKm).toEqual(printed(18.51))
    expect(s.belowBarriers.networkKm).toEqual(printed(10.09))
    // The one figure off the printed one: 8.536 km against 8.53, 6 m (the live model against model 122).
    expect(s.belowBarriers.streamKm).toBeCloseTo(8.53, 1)
    expect(Math.abs(s.belowBarriers.streamKm - 8.53)).toBeLessThan(0.007)
    expect(s.slopeClassesKm['03_waterbodies']).toEqual(printed(1.56))
    expect(s.slopeClassesKm['22']).toEqual(printed(1.77))
    expect(s.slopeClassesKm['30']).toEqual(printed(1.18))
    expect(s.barriersUpstream).toHaveLength(5)
  })

  it('reproduces access and habitat by species', () => {
    const bt = species(s, 'bt'),
      co = species(s, 'co'),
      ch = species(s, 'ch')
    expect(bt.networkKm).toEqual(printed(11.74))
    expect(bt.streamKm).toEqual(printed(10.18))
    expect(bt.belowBarriers.networkKm).toEqual(printed(7.54))
    expect(bt.spawningKm).toBeCloseTo(3.175985, 3)
    expect(bt.rearingKm).toBeCloseTo(4.447, 3)
    expect(co.networkKm).toEqual(printed(6.43))
    expect(co.streamKm).toEqual(printed(5.25))
    expect(co.belowBarriers.networkKm).toEqual(printed(5.55))
    expect(co.spawningKm).toBeCloseTo(3.175985, 3)
    expect(co.rearingKm).toBeCloseTo(3.955816, 3)
    expect(co.spawningRearingKm).toBeCloseTo(3.955816, 3)
    expect(co.belowBarriers).toMatchObject({ spawningKm: printed(3.18), rearingKm: printed(3.96) })
    expect(ch).toMatchObject({ spawningKm: 0, rearingKm: expect.closeTo(1.523289, 3) })
    expect(species(s, 'cm').rearingKm).toBeNull()
  })
})

describe('the pieces above a point', () => {
  const { trace, segments } = load('196332')
  it('cuts the piece the point falls in, pro rata', () => {
    // Move the start 400 m up the first feature: bcfishpass's 850 m piece from 1127 keeps 450 m of it.
    const moved = trace.map((t, i) => (i === 0 ? { ...t, measureM: t.measureM + 400, lengthM: t.lengthM - 400 } : t))
    const pieces = upstreamPieces(moved, segments)
    const first = pieces.find((p) => p.linearFeatureId === trace[0].linearFeatureId)!
    expect(first.measureM).toBeCloseTo(1527, 3)
    expect(first.lengthM).toEqual(printed(450.149))
    expect(summarizeUpstream(pieces).totalNetworkKm).toBeCloseTo(5.696, 3)
  })

  it('names the strongest flag for drawing', () => {
    const piece = segments.find((p) => (p.rearing.bt ?? 0) > 0 && !(p.spawning.bt ?? 0))!
    expect(habitatOf(piece, 'bt')).toBe('rearing')
    expect(habitatOf(piece, 'st')).toBe('none')
  })

  it('refuses an answer with no feature list', () => {
    expect(() => parseUpstreamTrace({})).toThrow(/no feature list/)
    expect(() => parseHabitatSegments(null)).toThrow(/no feature list/)
  })
})

describe('lineAbove', () => {
  it('keeps the part of a line above a share of its length from its downstream end', () => {
    const line: GeoJSON.LineString = {
      type: 'LineString',
      coordinates: [
        [0, 0],
        [0, 1],
        [0, 3],
      ],
    }
    expect(lineAbove(line, 0.5)).toEqual({
      type: 'LineString',
      coordinates: [
        [0, 1.5],
        [0, 3],
      ],
    })
    expect(lineAbove(line, 0.25)).toEqual({
      type: 'LineString',
      coordinates: [
        [0, 0.75],
        [0, 1],
        [0, 3],
      ],
    })
    expect(lineAbove(line, 0)).toBe(line)
  })
})
