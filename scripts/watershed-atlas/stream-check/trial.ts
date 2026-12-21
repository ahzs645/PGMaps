/** Three hypothetical alternatives over one FWA reach. No pipe or road has been surveyed. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { analyzeRoad } from '../../../src/pages/dev-forestry-roads/engine'
import { createEngineeringDesign } from '../../../src/pages/dev-forestry-roads/engineeringTypes'
import { analyzeFullCostConnector } from '../../../src/pages/dev-forestry-roads/fullCostComparison'
import { DEFAULT_DRAINAGE_SETTINGS } from '../../../src/pages/dev-forestry-roads/drainageRun'
import {
  DEFAULT_ROAD_SETTINGS,
  DEFAULT_TEMPLATE,
  rasterSource,
  roadProjection,
  validateRoadRaster,
} from '../../../src/pages/dev-forestry-roads/terrain'
import {
  parseProject,
  serializeProject,
  projectGeoJson,
  importContextGeoJson,
} from '../../../src/pages/dev-forestry-roads/project'
import type { Alignment, Coordinate, RoadProject } from '../../../src/pages/dev-forestry-roads/types'
const [input, out] = process.argv.slice(2)
const tile = '093g049_4_4_4'
const load = (ext: string) => readFileSync(join(input, tile + ext))
const meta = JSON.parse(load('.grid.json').toString())
const buf = load('.f32')
const raw = new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4)
const width = 600,
  height = 600
const crop = new Float32Array(width * height)
for (let y = 0; y < height; y++) {
  const offset = (y + 277) * meta.width + 27
  crop.set(raw.subarray(offset, offset + width), y * width)
}
const raster = validateRoadRaster({
  width,
  height,
  id: tile,
  name: 'LiDARBC 2025 · ' + tile,
  kind: 'terrain',
  epsg: 3157,
  sha256: createHash('sha256').update(crop).digest('hex'),
  pixelSize: [1, -1],
  origin: [meta.origin[0] + 27, meta.origin[1] - 277],
  acquired: '2025',
  verticalReference: 'CGVD2013',
  values: Array.from(crop, (v) => (Number.isFinite(v) ? v : null)),
})
const source = rasterSource(raster)
const feature = JSON.parse(load('.json').toString()).features.find(
  (f: GeoJSON.Feature) => f.properties?.linear_feature_id === 700824445,
)
// The served field width can include the very observations used to check predictions.
const { upstream_area_ha, map_upstream } = feature.properties
const context = importContextGeoJson({
  type: 'FeatureCollection',
  features: [
    {
      ...feature,
      properties: { name: 'FWA 700824445 · width model', kind: 'stream', upstream_area_ha, map_upstream },
      geometry: { type: 'LineString', coordinates: feature.geometry.coordinates.map(([x, y]: number[]) => [x, y]) },
    },
  ],
})
const projection = roadProjection(3157)
const area = (x: number, y: number) => projection.inverse([x, y]) as Coordinate
const settings = DEFAULT_ROAD_SETTINGS
const watershed = { resolutionM: 1, settings: { ...DEFAULT_DRAINAGE_SETTINGS, bufferM: 150, streamThresholdHa: 1 } }
const roads = [0, -60, 60].map((dy, i): Alignment => {
  const id = 'test-' + i
  const coordinates = [area(551600, 5927628), area(551720, 5927628 + dy), area(551840, 5927628)]
  const road: Alignment = {
    id,
    name: ['Central · 1.2 m trial pipe', 'South · 2.4 m trial pipe', 'North · structure unresolved'][i],
    color: ['#c2410c', '#047857', '#4338ca'][i],
    points: coordinates.map((coordinate, k) => ({ coordinate, radiusM: 0, id: id + '-' + k })),
    template: { ...DEFAULT_TEMPLATE },
    vertical: [],
    overrides: [],
    engineering: createEngineeringDesign(),
  }
  const check = analyzeRoad(road, source, settings, context, { watershed })
  const hit = check.streamScreen!.mapped[0]
  assert(hit && check.streamScreen!.mapped.length === 1)
  if (i < 2)
    road.engineering!.culverts = [
      {
        sourceFeatureId: hit.featureId,
        name: 'Unpriced trial pipe',
        id: 'pipe-' + i,
        kind: 'stream',
        chainage: hit.chainage,
        diameterM: i === 0 ? 1.2 : 2.4,
        skewDegrees: 0,
        lengthM: 20,
        inletInvertM: null,
        outletInvertM: null,
        minCoverM: 0.3,
        unitCost: 0,
        fixedCost: 0,
      },
    ]
  return road
})
const project: RoadProject = parseProject({
  schema: 'pgmaps-road-project-v1',
  name: 'PG · hypothetical crossings on FWA 700824445',
  terrain: {
    kind: 'geotiff',
    raster,
    resolutionM: 1,
    epsg: raster.epsg,
    name: raster.name,
    verticalReference: raster.verticalReference,
    sha256: raster.sha256,
  },
  settings,
  activeAlignmentId: roads[0].id,
  alignments: roads,
  context,
  cables: [],
  drainage: { settings: watershed.settings, records: [] },
})
const saved = serializeProject(project)
const restored = parseProject(saved)
const analyses = new Map<string, ReturnType<typeof analyzeRoad>>()
const results = restored.alignments.map((road, i) => {
  const analyze = (on: boolean) =>
    analyzeFullCostConnector(road, source, restored.settings, restored.context, on ? { watershed } : undefined)
  const priced = analyze(true)
  const screen = priced.streamScreen!
  analyses.set(road.id, analyzeRoad(road, source, restored.settings, restored.context, { watershed }))
  assert.equal(priced.estimatedCost, analyze(false).estimatedCost)
  assert.equal(screen.mapped[0].constriction, ['high', 'low', null][i])
  assert.equal(screen.mapped[0].candidate, null)
  assert.equal(screen.mapped[0].alternatives?.ifFishOrWatershed, 'S3')
  assert(screen.ground && !screen.ground.gaps)
  console.log(
    road.name,
    screen.mapped[0].chainage,
    screen.mapped[0].widthRatio,
    screen.ground.contacts.length,
    screen.ground.missing,
    priced.coveragePercent,
  )
  return { road: road.name, line: priced.centerline, coverage: priced.coveragePercent, screen }
})
writeFileSync(join(out, 'Prince-George.road.json'), saved)
writeFileSync(join(out, 'alternatives.json'), JSON.stringify(results, null, 2))
const layers = projectGeoJson(restored, analyses)
assert.equal(layers.features.filter((f) => f.properties?.watershed_screen?.preliminary).length, 3)
writeFileSync(join(out, 'Prince-George.geojson'), JSON.stringify(layers))
