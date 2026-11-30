import { describe, expect, it } from 'vitest'
import { assess } from '../../../../packages/legal-rules/engine/evaluate'
import { releaseKey } from '../../../../packages/legal-rules/src/contract'
import { defaults } from '@/lib/legal/library'
import { setFact } from '@/lib/legal/review/caseEdits'
import { caseInputs } from '@/lib/legal/review/measurements'
import { questions } from '@/lib/legal/review/questions'
import { buildCrossingRegister } from '../crossingRegister'
import type { DrainageEvidence } from '../drainageEvidence'
import { analyzeRoad, offsetCoordinate } from '../engine'
import { createEngineeringDesign } from '../engineeringTypes'
import { parseProject } from '../project'
import { assessReadiness } from '../readiness'
import { assessCostReadiness } from '../costReadiness'
import { createDemoProject, DEFAULT_ROAD_SETTINGS, DEFAULT_TEMPLATE } from '../terrain'
import type { Alignment, ContextFeature, Coordinate, TerrainSource } from '../types'
import {
  crossingCase,
  crossingCases,
  ROAD_INSTRUMENTS,
  ROAD_MEASURES,
  roadCase,
  roadLegalMeasurements,
  roadOffers,
  withCrossingCase,
  withRoadCase,
} from './roadLegal'
import { parseRoadLegal } from './roadLegalRecord'

const origin: Coordinate = [-122.8, 53.9]
const xy = (east: number, north: number) =>
  offsetCoordinate(origin, (Math.atan2(east, north) * 180) / Math.PI, Math.hypot(east, north))
const hillside: TerrainSource = {
  elevationAt: (lon, lat) => {
    const north = (((lat - origin[1]) * Math.PI) / 180) * 6371008.8
    const east = (((lon - origin[0]) * Math.PI) / 180) * 6371008.8 * Math.cos((origin[1] * Math.PI) / 180)
    return 800 + north * 0.05 - east * 0.1
  },
}
const road = (patch: Partial<Alignment> = {}): Alignment => ({
  id: 'spur',
  name: 'Spur 12-A',
  color: '#16817a',
  points: [
    { id: 'a', coordinate: xy(0, 0), radiusM: 0 },
    { id: 'b', coordinate: xy(0, 200), radiusM: 35 },
    { id: 'c', coordinate: xy(120, 360), radiusM: 0 },
  ],
  vertical: [
    { id: 'v0', chainage: 0, elevation: 800, curveLength: 0 },
    { id: 'v1', chainage: 200, elevation: 810, curveLength: 40 },
    { id: 'v2', chainage: 396, elevation: 806, curveLength: 0 },
  ],
  template: { ...DEFAULT_TEMPLATE },
  overrides: [],
  engineering: createEngineeringDesign(),
  ...patch,
})
const crossingStream = (id: string, north: number): ContextFeature => ({
  id,
  name: `Imported stream ${id}`,
  kind: 'stream',
  geometry: { type: 'LineString', coordinates: [xy(-60, north), xy(60, north)] },
})
/** A stream 40 m east of the road running beside it: inside its unresolved 100 m screen. */
const besideStream: ContextFeature = {
  id: 'beside',
  name: 'Imported stream beside',
  kind: 'stream',
  geometry: { type: 'LineString', coordinates: [xy(40, 20), xy(40, 150)] },
}
const drainageRecord = (cellM: number, lowPoints: number) =>
  ({
    grid: { cellM, width: 10, height: 10, origin: [0, 0] },
    summary: { crossings: 0, redirected: 0, lowPoints, pondingAreaM2: 0, undersized: 0, culverts: 0, changedCells: 0 },
    features: { type: 'FeatureCollection', features: [] },
  }) as unknown as DrainageEvidence

function measure(
  context: ContextFeature[],
  drainage: { record?: DrainageEvidence; stale: boolean } = { stale: false },
) {
  const alignment = road()
  const analysis = analyzeRoad(alignment, hillside, DEFAULT_ROAD_SETTINGS, context)
  const register = buildCrossingRegister({ alignment, analysis, context, drainage })
  return {
    alignment,
    analysis,
    register,
    measurements: roadLegalMeasurements({ analysis, context, register, drainage }),
    rows: assessReadiness({
      settings: DEFAULT_ROAD_SETTINGS,
      terrain: { kind: 'geotiff', name: 'DTM-1m.tif', resolutionM: 1, verticalReference: 'CGVD2013' },
      context,
      alignment,
      analysis,
      cost: assessCostReadiness(analysis, alignment, DEFAULT_ROAD_SETTINGS, 'CAD'),
      drainage,
      register,
    }),
  }
}
const value = (m: ReturnType<typeof measure>, operation: string) =>
  m.measurements.find((x) => x.operation === operation)?.value

describe('the road designer’s figures for the road rules', () => {
  it('measures the road beside a stream away from a crossing, and agrees with Review’s riparian row', () => {
    const beside = measure([besideStream])
    const length = value(beside, 'road-riparian-screen-v1') as number
    expect(length).toBeGreaterThan(100)
    expect(beside.rows.find((r) => r.id === 'riparian-areas')?.state).toBe('attention')
    expect(beside.measurements[0].evidence).toMatch(/100 m screen/)
    // A stream the road only crosses: inside the screen only at the crossing, which is left to the crossing review.
    const crossed = measure([crossingStream('1', 100)])
    expect(value(crossed, 'road-riparian-screen-v1')).toBe(0)
    expect(crossed.rows.find((r) => r.id === 'riparian-areas')?.state).toBe('met')
  })

  it('withholds the riparian figure without streams, as Review leaves the row not assessed', () => {
    const none = measure([])
    expect(value(none, 'road-riparian-screen-v1')).toBeNull()
    expect(none.rows.find((r) => r.id === 'riparian-areas')?.state).toBe('not-assessed')
  })

  it('counts cross-drain candidates only from a current check on fine cells', () => {
    expect(value(measure([]), 'road-cross-drains-v1')).toBeNull()
    expect(value(measure([], { record: drainageRecord(1, 3), stale: true }), 'road-cross-drains-v1')).toBeNull()
    expect(value(measure([], { record: drainageRecord(5, 3), stale: false }), 'road-cross-drains-v1')).toBeNull()
    expect(value(measure([], { record: drainageRecord(1, 3), stale: false }), 'road-cross-drains-v1')).toBe(3)
  })

  it('raises FPPR s. 50(1) from the measured length, and holds the s. 50(1)(b) claim beside it', () => {
    const m = measure([besideStream])
    let review = roadCase(undefined, '2026-11-17', defaults)
    const pack = defaults.find((p) => ROAD_INSTRUMENTS.includes(p.id) && review.selected.includes(releaseKey(p)))!
    review = setFact(review, pack, 'constructs-road', true)
    const run = (r: typeof review) =>
      assess(r.date, [pack], caseInputs([pack], r, m.measurements, { measures: ROAD_MEASURES })).releases[0]
    const finding = run(review).findings.find((f) => f.rule === 'road-in-rma')!
    expect(finding.status).toBe('review_required')
    // The measured figure is never asked of the reviewer.
    const release = run(review)
    expect(
      questions(pack, release.facts, release.findings, new Set(['rma-alongside', 'unrelieved-cross-drains'])).some(
        (q) => q.fact.id === 'rma-alongside' && q.state === 'open',
      ),
    ).toBe(false)
    // A claim stays beside the raised finding; it never clears it.
    review = setFact(review, pack, 'rma-no-option', true)
    const claimed = {
      ...review,
      sets: {
        ...review.sets,
        [releaseKey(pack)]: {
          ...review.sets[releaseKey(pack)],
          claims: [{ rule: 'road-in-rma', exception: 'no-option' }],
        },
      },
    }
    const after = run(claimed).findings.find((f) => f.rule === 'road-in-rma')!
    expect(after.status).toBe('review_required')
    expect('exception' in after && after.exception?.standing).toBe('relied_on')
  })

  it('raises FPPR s. 39 from unrelieved cross-drain candidates, and leaves it open while the check is withheld', () => {
    let review = roadCase(undefined, '2026-11-17', defaults)
    const pack = defaults.find((p) => ROAD_INSTRUMENTS.includes(p.id) && review.selected.includes(releaseKey(p)))!
    review = setFact(setFact(review, pack, 'authorized-person', true), pack, 'constructs-road', true)
    const status = (drainage: { record?: DrainageEvidence; stale: boolean }) =>
      assess(
        review.date,
        [pack],
        caseInputs([pack], review, measure([], drainage).measurements, { measures: ROAD_MEASURES }),
      ).releases[0].findings.find((f) => f.rule === 'surface-drainage')!.status
    expect(status({ record: drainageRecord(1, 2), stale: false })).toBe('review_required')
    expect(status({ stale: false })).toBe('missing_evidence')
    // No candidates, and the reviewer says no pattern changes: settled.
    const settled = setFact(review, pack, 'drainage-altered', false)
    expect(
      assess(
        settled.date,
        [pack],
        caseInputs([pack], settled, measure([], { record: drainageRecord(1, 0), stale: false }).measurements, {
          measures: ROAD_MEASURES,
        }),
      ).releases[0].findings.find((f) => f.rule === 'surface-drainage')!.status,
    ).toBe('condition_not_triggered')
  })

  it('offers that the road is constructed only for a road designed here', () => {
    expect(roadOffers({})).toMatchObject([{ fact: 'constructs-road', value: true }])
    expect(roadOffers({ mappedRoad: { source: 'ften' } })).toEqual([])
  })

  it('keeps a case per mapped crossing by its register row, and lists one whose crossing left the road', () => {
    const m = measure([crossingStream('1', 100)])
    const rows = crossingCases(undefined, m.register)
    expect(rows.rows).toHaveLength(1)
    const id = rows.rows[0].row.id
    expect(id.startsWith('mapped:')).toBe(true)
    let record = withCrossingCase(undefined, id, crossingCase(undefined, id, defaults))
    record = withCrossingCase(record, 'mapped:gone', crossingCase(undefined, 'mapped:gone'))
    record = withRoadCase(record, roadCase(record))
    expect(crossingCases(record, m.register).offRoad).toEqual(['mapped:gone'])
    expect(
      crossingCase(record, id)
        .selected.map((k) => k.split('@')[0])
        .sort(),
    ).toEqual(['bc.fppr-crossings', 'bc.water-crossings'])
  })

  it('saves the record with the road and reads it back, leaving out a case that does not read', () => {
    const record = withRoadCase(undefined, roadCase(undefined, '2026-11-17', defaults))
    expect(parseRoadLegal(JSON.parse(JSON.stringify(record)))).toEqual(record)
    expect(parseRoadLegal({ road: { date: 'x' }, crossings: { 'mapped:1': {} } })).toBeUndefined()
    const project = createDemoProject()
    const withLegal = { ...project, alignments: project.alignments.map((a, i) => (i ? a : { ...a, legal: record })) }
    const read = parseProject(JSON.parse(JSON.stringify(withLegal)))
    expect(read.alignments[0].legal).toEqual(record)
    expect(parseProject(JSON.parse(JSON.stringify(project))).alignments[0].legal).toBeUndefined()
  })
})
