import { expect, it, vi } from 'vitest'
import {
  BC_OPEN_LICENCE,
  describeCutblock,
  describeStand,
  parseStands,
  parseCutblocks,
  parseForestRoads,
} from '@/maps/outdoors/bcLayers'
import { detailLevel } from '@/maps/outdoors/regionalReads'
import { regionalCamera } from '../src/outdoors/regional'
import {
  defaultRoads,
  forestSurvey,
  forestZoom,
  reportText,
  reviewSite,
  type ForestRead,
} from '../src/forestry/siteReview'

const point: [number, number] = [-123, 54]
const site = { point, zoom: forestZoom }
const bounds: [number, number, number, number] = [-123.02, 53.98, -122.98, 54.02]
function read(collection: GeoJSON.FeatureCollection): ForestRead {
  return {
    loading: false,
    error: null,
    belowMinZoom: false,
    window: { key: 'test', bounds, view: bounds, level: detailLevel(bounds, site.zoom) },
    data: { collection, truncated: false },
  }
}
const ring = (r: number) => [
  [-123 - r, 54 - r],
  [-123 - r, 54 + r],
  [-123 + r, 54 + r],
  [-123 + r, 54 - r],
  [-123 - r, 54 - r],
]
const feature = (geometry: GeoJSON.Geometry, properties: Record<string, unknown>) => ({
  type: 'Feature',
  geometry,
  properties,
})
const stands = parseStands({
  features: [
    feature(
      { type: 'MultiPolygon', coordinates: [[ring(0.01)]] },
      {
        FEATURE_ID: 12,
        BCLCS_LEVEL_1: 'V',
        BCLCS_LEVEL_2: 'T',
        CROWN_CLOSURE: 65,
        PROJ_HEIGHT_1: 4.5,
        PROJ_AGE_1: 14,
        SPECIES_CD_1: 'PLI',
      },
    ),
    feature(
      { type: 'Polygon', coordinates: [ring(0.02), ring(0.005)] },
      { FEATURE_ID: 34, BCLCS_LEVEL_1: 'V', BCLCS_LEVEL_2: 'N' },
    ),
  ],
})
const blocks = parseCutblocks(
  [
    feature(
      { type: 'Polygon', coordinates: [ring(0.01)] },
      { VCCB_SYSID: 46, HARVEST_START_YEAR_CALENDAR: 2020, AREA_HA: 12.34, DATA_SOURCE: 'RESULTS' },
    ),
    feature(
      { type: 'Polygon', coordinates: [ring(0.005)] },
      { VCCB_SYSID: 47, HARVEST_START_YEAR_CALENDAR: 2030, HARVEST_MID_YEAR_CALENDAR: 1990 },
    ),
  ],
  2026,
)
const line = (delta: number) => [
  [-123.01, 54 + delta],
  [-122.99, 54 + delta],
]
const roads = parseForestRoads([
  feature(
    { type: 'LineString', coordinates: line(0.006) },
    { OBJECTID: 1, FILE_TYPE_CODE: 'B40', LIFE_CYCLE_STATUS_CODE: 'RETIRED' },
  ),
  feature(
    { type: 'MultiLineString', coordinates: [line(0.008), line(0.002)] },
    { OBJECTID: 1, FILE_TYPE_CODE: 'B40', LIFE_CYCLE_STATUS_CODE: 'RETIRED' },
  ),
  feature(
    { type: 'LineString', coordinates: line(0.003) },
    { OBJECTID: 2, FILE_TYPE_CODE: 'B01', FILE_TYPE_DESCRIPTION: 'Road Permit', LIFE_CYCLE_STATUS_CODE: 'ACTIVE' },
  ),
])
const reads = { stands: read(stands.collection), cutblocks: read(blocks), roads: read(roads) }

it('uses web descriptions and harvest uncertainty for the actual point, including holes and overlapping harvests', () => {
  const { results } = reviewSite(site, reads, defaultRoads)
  expect(results.stands.cards).toEqual([{ id: '12', ...describeStand(stands.collection.features[0].properties) }])
  expect(results.cutblocks.cards).toEqual(
    blocks.features.map(({ properties }) => ({ id: properties.id, ...describeCutblock(properties) })),
  )
  const changed = reviewSite({ ...site, point: [-122.984, 54] }, reads, defaultRoads)
  expect(changed.results.stands.cards.map((c) => c.id)).toEqual(['34'])
  expect(changed.results.cutblocks.cards).toHaveLength(0)
})
it('ranks closest points on multipart sections, deduplicates, and keeps access cautions with the chosen type', () => {
  const all = reviewSite(site, reads, defaultRoads).results.roads.cards
  expect(all.map((c) => c.id)).toEqual(['1', '2'])
  expect(all[0].metres).toBeCloseTo(222, 0)
  expect(all[0].nearest?.[0]).toBeCloseTo(point[0], 5)
  expect(all[0].caution).toContain('Retired tenure')
  expect(all[1].caution).toContain('not road condition')
  expect(reviewSite(site, reads, { type: 'all', retired: false }).results.roads.cards).toEqual(all.slice(1))
  expect(reviewSite(site, reads, { type: 'other', retired: true }).results.roads.cards).toEqual(all.slice(1))
  expect(reviewSite(site, reads, { type: 'service', retired: true }).results.roads.cards).toEqual(all.slice(0, 1))
})
it('withholds stale records until the current site, zoom and source coverage agree', () => {
  for (const patch of [
    { error: 'unavailable' },
    { belowMinZoom: true },
    { loading: true },
    { window: null },
    { window: { ...reads.roads.window!, level: 2 } },
  ]) {
    const result = reviewSite(site, { roads: { ...reads.roads, ...patch } }, defaultRoads)
    expect(result.results.roads).toMatchObject({ ready: false, cards: [] })
  }
  const outside = reviewSite({ ...site, point: [-121, 54] }, reads, defaultRoads)
  expect(outside.results.stands.ready).toBe(false)
  expect(reviewSite({ ...site, zoom: forestZoom - 1 }, reads, defaultRoads).results.roads.ready).toBe(false)
})
it('reviews the last settled camera or tap, and preserves the source limits in a comparison', () => {
  const camera = regionalCamera()
  const survey = forestSurvey()
  camera.update({ center: point, zoom: forestZoom, bounds }, false)
  const stop = camera.settled(survey.focus)
  const changed = vi.fn()
  const release = survey.subscribe(changed)
  camera.update({ center: [-123.01, 54], zoom: forestZoom, bounds }, true)
  expect(changed).not.toHaveBeenCalled()
  expect(survey.get().site).toEqual(site)
  survey.report('stands', { ...reads.stands, data: { ...reads.stands.data!, truncated: true } })
  const pin = reviewSite(survey.get().site!, survey.get().reads, defaultRoads)
  survey.update({ pin })
  const tapped: [number, number] = [-123.019, 54]
  survey.focus(tapped)
  release()
  stop()
  camera.update({ center: point, zoom: forestZoom, bounds }, false)
  expect(changed).toHaveBeenCalledTimes(3)
  expect(survey.get().site?.point).toEqual(tapped)
  const text = reportText(reviewSite(survey.get().site!, reads, { type: 'service', retired: false }), survey.get().pin)
  expect(text).toContain(BC_OPEN_LICENCE)
  expect(text).toContain('Pinned site')
  expect(text).toContain('Partial records')
  expect(text).toContain('Excluding retired tenures')
  expect(text).toContain('Straight-line')
})
