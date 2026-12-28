/** A test alignment across a LiDAR-derived channel. No surveyed road, site or pipe is implied. */
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { catchmentChangeFromFeatures } from '../../src/lib/watershed/catchments'
import { analyzeRoad } from '../../src/pages/dev-forestry-roads/engine'
import { createEngineeringDesign } from '../../src/pages/dev-forestry-roads/engineeringTypes'
import { createDrainageEvidence, drainageInputFingerprint } from '../../src/pages/dev-forestry-roads/drainageEvidence'
import { DEFAULT_DRAINAGE_SETTINGS, runDrainage } from '../../src/pages/dev-forestry-roads/drainageRun'
import { parseProject, serializeProject } from '../../src/pages/dev-forestry-roads/project'
import {
  DEFAULT_ROAD_SETTINGS,
  DEFAULT_TEMPLATE,
  localMetricGrid,
  rasterSource,
  roadProjection,
  validateRoadRaster,
} from '../../src/pages/dev-forestry-roads/terrain'
import type { Alignment, Coordinate, Culvert, RoadProject } from '../../src/pages/dev-forestry-roads/types'

const [, , folder, output] = process.argv
const grid = JSON.parse(readFileSync(join(folder, 'grid.json'), 'utf8'))
const data = readFileSync(join(folder, 'dem.f32'))
const cells = new Float32Array(data.buffer, data.byteOffset, data.length / 4)
const raster = validateRoadRaster({
  ...grid,
  id: 'graham-1m',
  name: 'Graham Lake headwaters · LiDARBC 2018–19',
  kind: 'terrain',
  epsg: 3157,
  pixelSize: [1, -1],
  acquired: '2018–19',
  verticalReference: 'LiDARBC source heights in metres, vertical datum unverified',
  values: Array.from(cells, (v) => (Number.isFinite(v) ? v : null)),
})
const projection = roadProjection(3157)
const coordinate = (x: number, y: number) => projection.inverse([x, y]) as Coordinate
const culvert: Culvert = {
  id: 'trial-pipe',
  name: 'Trial pipe',
  kind: 'stream',
  chainage: 97.22,
  skewDegrees: 0,
  lengthM: 20,
  diameterM: 0.8,
  inletInvertM: 75.9,
  outletInvertM: 75.6,
  minCoverM: 0.3,
  unitCost: 0,
  fixedCost: 0,
}
function alignment(
  id: 'fill-only' | 'with-pipe' | 'offset-pipe',
  name: string,
  color: string,
  pipe?: Culvert,
): Alignment {
  return {
    id,
    name,
    color,
    points: [
      { id: 'a', coordinate: coordinate(370301, 5488440), radiusM: 0 },
      { id: 'b', coordinate: coordinate(370501, 5488440), radiusM: 0 },
    ],
    vertical: [
      { id: 'v0', chainage: 0, elevation: 78.5, curveLength: 0 },
      { id: 'v1', chainage: 199, elevation: 77.5, curveLength: 0 },
    ],
    template: { ...DEFAULT_TEMPLATE },
    overrides: [],
    engineering: { ...createEngineeringDesign(), culverts: pipe ? [pipe] : [] },
  }
}
const project: RoadProject = parseProject({
  schema: 'pgmaps-road-project-v1',
  name: 'Graham Lake · hypothetical road drainage test',
  activeAlignmentId: 'with-pipe',
  terrain: {
    kind: 'geotiff',
    raster,
    resolutionM: 1,
    epsg: raster.epsg,
    verticalReference: raster.verticalReference,
    sha256: raster.sha256,
    name: raster.name,
  },
  settings: DEFAULT_ROAD_SETTINGS,
  alignments: [
    alignment('fill-only', 'Trial fill only', '#be6021'),
    alignment('with-pipe', 'Trial culvert at 97.22 m', '#167664', culvert),
    alignment('offset-pipe', 'Trial culvert at 100 m', '#554594', {
      ...culvert,
      id: 'offset',
      name: 'Offset pipe',
      chainage: 100,
    }),
  ],
  context: [],
  cables: [],
  drainage: {
    settings: { ...DEFAULT_DRAINAGE_SETTINGS, bufferM: 400, streamThresholdHa: 2 },
    records: [],
    pourPoint: { coordinate: coordinate(370401, 5488420), surface: 'existing', snapRadiusM: 5 },
  },
})
const terrain = rasterSource(project.terrain.raster!)
const drainage = project.drainage!
const layers: GeoJSON.Feature[] = []
const results = project.alignments.map((road) => {
  const analysis = analyzeRoad(road, terrain, project.settings)
  const inputs = {
    terrain,
    analysis,
    culverts: road.engineering!.culverts,
    ...localMetricGrid(road.points[0].coordinate),
    resolutionM: project.terrain.resolutionM,
    settings: drainage.settings,
    pourPoint: drainage.pourPoint,
  }
  const run = runDrainage(inputs)
  const outlet = run.catchment!
  const change = outlet.change!
  assert(run.cellM === 1 && run.changedCells > 0 && change)
  assert(Math.abs(change.designAreaHa - change.existingAreaHa - change.gainedHa + change.lostHa) < 1e-8)
  assert.equal(outlet.feature.properties.areaHa, change.existingAreaHa)
  // Request the other polygon for GIS review. Radius zero locks the cell chosen by the first run.
  const design = runDrainage({
    ...inputs,
    pourPoint: { surface: 'design', snapRadiusM: 0, coordinate: outlet.snappedCoordinate },
  }).catchment!
  assert.equal(design.outletCell, outlet.outletCell)
  assert.deepEqual(design.change, change)
  const add = (feature: GeoJSON.Feature, scenario: string) =>
    layers.push({ ...feature, properties: { ...feature.properties, scenario } })
  if (!layers.length) {
    add(outlet.feature, 'existing')
    add(
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: outlet.snappedCoordinate },
        properties: { role: 'outlet' },
      },
      'existing',
    )
    add(
      {
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: road.points.map((p) => p.coordinate) },
        properties: { role: 'alignment' },
      },
      'all',
    )
  }
  add(design.feature, road.id)
  for (const feature of run.plan.features) if (feature.properties?.role === 'stream-design') add(feature, road.id)
  const record = createDrainageEvidence(run, {
    alignment: road,
    terrain: project.terrain,
    roadSettings: project.settings,
    settings: drainage.settings,
    pourPoint: drainage.pourPoint,
  })
  drainage.records.push(record)
  return {
    id: road.id,
    cellM: run.cellM,
    changedCells: run.changedCells,
    outlet: outlet.snappedCoordinate,
    ...change,
    crossings: run.crossings.map((c) => ({
      stationM: c.chainage,
      through: c.throughCulvertId,
      divertedM: c.divertedM,
    })),
    pipeCount: run.culverts.length,
    barrelAreasHa: run.culverts.map((c) => c.designAreaHa),
    warnings: run.warnings,
  }
})
assert.deepEqual(results[0].outlet, results[1].outlet)
assert.equal(results[0].existingAreaHa, results[1].existingAreaHa)
assert.deepEqual(results[0].outlet, results[2].outlet)
assert(results.every((r) => !r.comparisonTruncated && r.existingAreaHa === results[0].existingAreaHa))
assert.equal(results[0].pipeCount, 0)
assert.equal(results[1].pipeCount, 1)
assert.equal(results[2].pipeCount, 1)
assert.equal(results[1].crossings[0].through, culvert.id)
assert.equal(results[2].crossings[0].through, null)
assert(results[0].overlapFraction < 0.01 && results[1].overlapFraction > 0.99 && results[2].overlapFraction > 0.99)
const serialized = serializeProject(project)
const reopened = parseProject(JSON.parse(serialized))
for (const record of reopened.drainage!.records) {
  const saved = catchmentChangeFromFeatures(record.features.features)
  assert(saved)
  const expected = results.find((result) => result.id === record.alignmentId)!
  assert.equal(saved.overlapFraction, expected.overlapFraction)
  const alignment = reopened.alignments.find((a) => a.id === record.alignmentId)!
  assert.equal(
    record.fingerprint,
    drainageInputFingerprint({
      alignment,
      terrain: reopened.terrain,
      roadSettings: reopened.settings,
      settings: reopened.drainage!.settings,
      pourPoint: reopened.drainage!.pourPoint,
    }),
  )
}
writeFileSync(
  join(output, 'graham-road-layers.geojson'),
  JSON.stringify({
    type: 'FeatureCollection',
    features: layers,
    attribution:
      'Hypothetical PGMaps road trial. Contains information licensed under the Open Government Licence – British Columbia (LiDARBC).',
  }),
)
writeFileSync(join(output, 'graham-road-project.json'), serialized)
writeFileSync(join(output, 'graham-road-results.json'), JSON.stringify(results, null, 2) + '\n')
console.log(results)
