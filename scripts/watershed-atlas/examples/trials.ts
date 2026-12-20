/** Build the road examples from the existing DK045 field kit and the Marvin crop. */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import assert from 'node:assert/strict'
import { createEngineeringDesign } from '../../../src/pages/dev-forestry-roads/engineeringTypes'
import { analyzeRoad } from '../../../src/pages/dev-forestry-roads/engine'
import { analyzeFullCostConnector } from '../../../src/pages/dev-forestry-roads/fullCostComparison'
import { DEFAULT_DRAINAGE_SETTINGS } from '../../../src/pages/dev-forestry-roads/drainageRun'
import {
  DEFAULT_ROAD_SETTINGS,
  DEFAULT_TEMPLATE,
  rasterSource,
  roadProjection,
  validateRoadRaster,
} from '../../../src/pages/dev-forestry-roads/terrain'
import { importContextGeoJson, parseProject, serializeProject } from '../../../src/pages/dev-forestry-roads/project'
import { riparianPlan } from '../../../src/lib/watershed/riparianPlan'
import { terrainNetwork, drainageContacts } from '../../../src/lib/watershed/terrainScreen'
import { extractStreams } from '../../../src/lib/watershed/flow'
import { crossingProximity } from '../../../src/lib/watershed/evidence'
import type { Coordinate } from '../../../src/lib/watershed/surfaceGrid'

const [kit, out, assets] = process.argv.slice(2)
const read = (n: string) => JSON.parse(readFileSync(join(out, n), 'utf8'))
const save = (n: string, x: unknown) => writeFileSync(join(out, n), JSON.stringify(x))
const base = read('marvin-dem.json')
const raster = validateRoadRaster({
  ...base,
  kind: 'terrain',
  id: '093g027-334',
  name: 'LiDARBC 093g027_3_3_4 · 1 m',
  verticalReference: 'CGVD2013',
  acquired: '2024-07-13',
  sha256: createHash('sha256').update(JSON.stringify(base.values)).digest('hex'),
})
const alignments = read('marvin-roads.geojson').features.map((f: GeoJSON.Feature<GeoJSON.LineString>, i: number) => ({
  id: f.properties!.name,
  name: f.properties!.name + ' · trial',
  color: ['#602f90', '#9a4116', '#026d88'][i],
  points: f.geometry.coordinates.map((coordinate, j) => ({ id: 'control-' + i + '-' + j, coordinate, radiusM: 0 })),
  template: { ...DEFAULT_TEMPLATE },
  vertical: [],
  overrides: [],
  engineering: createEngineeringDesign(),
}))
const marvin = parseProject({
  schema: 'pgmaps-road-project-v1',
  name: 'Marvin Creek · illustrative alignments',
  terrain: {
    kind: 'geotiff',
    raster,
    resolutionM: 1,
    epsg: 3157,
    name: raster.name,
    verticalReference: raster.verticalReference,
    sha256: raster.sha256,
  },
  settings: DEFAULT_ROAD_SETTINGS,
  activeAlignmentId: 'Central',
  alignments,
  cables: [],
  context: importContextGeoJson(read('marvin-context.geojson')),
  streamObservations: read('marvin-sites.json'),
  drainage: { settings: { ...DEFAULT_DRAINAGE_SETTINGS, bufferM: 100, streamThresholdHa: 1 }, records: [] },
})
const projection = roadProjection(3157)
const net = terrainNetwork({
  origin: base.origin,
  width: base.width,
  height: base.height,
  cellM: 1,
  values: Float64Array.from(base.values),
})
// Repeat with the entire published tile, including nodata at the perimeter.
const bytes = readFileSync(join(out, 'tile.f32'))
const tileNet = terrainNetwork({
  ...read('tile.json'),
  values: Float64Array.from(new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4)),
})
const thresholds = [0.5, 1, 2, 5]
for (const threshold of thresholds) {
  const streams = extractStreams(
    net.accumulation,
    net.directions,
    net.grid,
    (xy) => projection.inverse(xy) as Coordinate,
    { thresholdM2: threshold * 10000 },
  )
  save('channels-' + threshold + '.geojson', streams)
}
const dk = (key: string) => parseProject(readFileSync(join(kit, 'DK045-' + key + '.road.json'), 'utf8'))
const plan = dk('plan')
const revised = parseProject({
  ...plan,
  name: 'DK045 · revised trace',
  context: importContextGeoJson({
    type: 'FeatureCollection',
    features: [
      ...read('adjusted.geojson').features,
      ...read('adjusted-context.geojson').features.filter((f: GeoJSON.Feature) =>
        ['existing-road', 'harvest'].includes(f.properties?.kind),
      ),
    ],
  }),
})
save('adjusted-layers.geojson', riparianPlan(revised.context))
const records = []
for (const [name, input] of Object.entries({ dk045: revised, public: dk('public'), marvin })) {
  const saved = serializeProject(input)
  writeFileSync(join(out, name + '.road.json'), saved)
  writeFileSync(join(assets, name + '.road.gz'), gzipSync(saved))
  const project = parseProject(saved)
  const source = rasterSource(project.terrain.raster!)
  const isLidar = name === 'marvin'
  if (isLidar) assert.equal(project.streamObservations?.length, 2)
  for (const road of project.alignments) {
    const baseline = analyzeRoad(road, source, project.settings, project.context)
    for (const thresholdHa of isLidar ? thresholds : [1]) {
      const options = {
        watershed: {
          resolutionM: project.terrain.resolutionM,
          settings: { ...project.drainage!.settings, streamThresholdHa: thresholdHa },
        },
      }
      const roadRun = analyzeRoad(road, source, project.settings, project.context, options)
      const costRun = analyzeFullCostConnector(road, source, project.settings, project.context, options)
      const screen = roadRun.streamScreen!
      assert(screen.ground, screen.error)
      assert.equal(roadRun.estimatedCost, baseline.estimatedCost)
      assert.deepEqual(screen.mapped, costRun.streamScreen?.mapped)
      const line = roadRun.centerline.map((p) => projection.forward(p) as Coordinate)
      const native = isLidar
        ? drainageContacts(net, line, thresholdHa).contacts.map(({ xy, ...p }) => ({
            ...p,
            coordinate: projection.inverse(xy) as Coordinate,
          }))
        : []
      const tile = isLidar
        ? drainageContacts(tileNet, line, thresholdHa).contacts.map(({ xy, ...p }) => ({
            ...p,
            coordinate: projection.inverse(xy) as Coordinate,
          }))
        : []
      const mapped = screen.mapped.map(({ name, chainage, coordinate, importedClass, widthM, fish, candidate }) => ({
        name,
        chainage,
        coordinate,
        importedClass,
        widthM,
        fish,
        candidate,
      }))
      assert(mapped.every((m) => !m.candidate && m.fish === 'unresolved'))
      const nearby = crossingProximity(native, mapped)
      const ground = screen.ground
      records.push({
        example: name,
        road: road.id,
        length: roadRun.length,
        maxGrade: roadRun.maxGradePercent,
        coverage: roadRun.coveragePercent,
        thresholdHa,
        mapped,
        native: native.map((r, i) => ({ ...r, match: nearby[i].kind })),
        tile,
        corridor: ground,
        costUnchanged: true,
      })
      console.log(
        name,
        road.id,
        thresholdHa,
        mapped.map((x) => [Math.round(x.chainage), x.widthM?.toFixed(2)]),
        ground.cellM.toFixed(2),
        ground.contacts.map((c) => Math.round(c.chainage)),
        native.map((c, i) => [Math.round(c.chainage), c.limited, nearby[i].kind]),
      )
    }
  }
}
save('checks.json', records)
