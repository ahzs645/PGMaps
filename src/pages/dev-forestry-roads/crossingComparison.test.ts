import { expect, it } from 'vitest'
import { analyzeRoad } from './engine'
import { compareCrossings, structureReadKey } from './crossingComparison'
import { createDemoProject, terrainFromMetadata } from './terrain'
import { normalizeProvincialContext } from './bcStreamData'
import { assessmentFingerprint, EMPTY_STREAM_ASSESSMENT, RIPARIAN_RULES } from './streamClass'

const project = createDemoProject()
const road = project.alignments[0]
const terrain = terrainFromMetadata(project.terrain)!
const stream = project.context.find((f) => f.kind === 'stream')!
const analysis = analyzeRoad(road, terrain, project.settings, [stream])
const crossing = analysis.crossings[0]

it('counts each crossing and one outstanding review per reach, ignoring other context', () => {
  const repeated = { ...crossing, id: 'second', chainage: crossing.chainage + 200 }
  const result = {
    ...analysis,
    crossings: [crossing, repeated, { ...repeated, id: 'other', kind: 'existing-road' as const }],
  }
  expect(compareCrossings(road, result, [stream], new Map())).toMatchObject({
    count: 2,
    pending: 1,
    first: crossing,
    estimates: [{ label: 'unknown', count: 2 }],
  })
  const assessment = {
    ...EMPTY_STREAM_ASSESSMENT,
    reviewedClass: 'S3' as const,
    reviewedRules: `${RIPARIAN_RULES.id}@${RIPARIAN_RULES.consolidatedTo}`,
  }
  const reviewed = {
    ...stream,
    streamAssessment: {
      ...assessment,
      reviewedFingerprint: assessmentFingerprint(assessment, stream.geometry.coordinates),
    },
  }
  expect(compareCrossings(road, result, [reviewed], new Map()).pending).toBe(1)
  const allowed = { ...reviewed, riparianPolicy: { treatment: 'additional-cost' as const, costPerM: 1 } }
  expect(compareCrossings(road, result, [allowed], new Map()).pending).toBe(0)
})

it('keeps the waterbody size open until read and uses that read only at the matching site', () => {
  const { streams } = normalizeProvincialContext(
    {
      streams: [
        {
          type: 'Feature',
          properties: { OBJECTID: 42, EDGE_TYPE: 1400, STREAM_ORDER: 2 },
          geometry: stream.geometry as GeoJSON.LineString,
        },
      ],
      fish: [],
      watersheds: [],
      pscis: [],
      fdis: [],
    },
    [-122.84, 53.87, -122.8, 53.9],
    '2026-11-07T17:00:00.000Z',
  )
  const lake = { ...streams[0], id: stream.id }
  const reads = new Map([
    [structureReadKey(lake, crossing.coordinate), { kind: 'culvert' as const, incomplete: false }],
  ])
  expect(compareCrossings(road, analysis, [lake], new Map()).estimates[0].label).toBe('Check waterbody')
  expect(compareCrossings(road, analysis, [lake], reads).estimates).toEqual([{ label: 'culvert', count: 1 }])
  const moved = { ...analysis, crossings: [{ ...crossing, coordinate: road.points[0].coordinate }] }
  expect(compareCrossings(road, moved, [lake], reads).estimates[0].label).toBe('Check waterbody')
  // A mapped small stream alone gives no evidence that excludes an existing bridge.
  const small = { ...lake, streamSource: { ...lake.streamSource!, edgeType: 1000 } }
  const repeated = { ...crossing, id: 'second', chainage: crossing.chainage + 20 }
  const two = { ...analysis, crossings: [crossing, repeated] }
  expect(compareCrossings(road, two, [small], reads).estimates).toEqual([
    { label: 'Check structure', count: 2, check: crossing },
  ])
  const big = { ...lake, streamSource: { ...lake.streamSource!, streamOrder: 6 } }
  expect(compareCrossings(road, analysis, [big], reads).estimates[0].label).toBe('bridge')
})
