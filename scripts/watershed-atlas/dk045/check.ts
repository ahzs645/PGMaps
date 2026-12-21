/** Re-run the plan/public comparison against PG Maps' actual saved project and road engine. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { analyzeRoad } from '../../../src/pages/dev-forestry-roads/engine'
import { createEngineeringDesign } from '../../../src/pages/dev-forestry-roads/engineeringTypes'
import { DEFAULT_DRAINAGE_SETTINGS } from '../../../src/pages/dev-forestry-roads/drainageRun'
import {
  DEFAULT_ROAD_SETTINGS,
  DEFAULT_TEMPLATE,
  rasterSource,
  validateRoadRaster,
} from '../../../src/pages/dev-forestry-roads/terrain'
import { parseProject, serializeProject, importContextGeoJson } from '../../../src/pages/dev-forestry-roads/project'
import type { Alignment, Coordinate } from '../../../src/pages/dev-forestry-roads/types'
import { riparianPlan } from '../../../src/lib/watershed/riparianPlan'
import { RIPARIAN_WIDTHS, type RiparianClass } from '../../../src/lib/watershed/streamClass'

const folder = process.argv[2] ?? 'tmp/dk045'
const file = (name: string) => join(folder, 'DK045-' + name)
const read = (name: string) => JSON.parse(readFileSync(file(name), 'utf-8'))
const base = read('dem.json')
const raster = validateRoadRaster({
  ...base,
  name: 'NRCan MRDEM · 30 m · context only',
  id: 'mrdem-30',
  kind: 'terrain',
  verticalReference: 'CGVD2013',
  sha256: createHash('sha256').update(JSON.stringify(base.values)).digest('hex'),
})
const roads: Alignment[] = read('roads.geojson').features.map((f: GeoJSON.Feature<GeoJSON.LineString>, i: number) => {
  const id = f.properties?.name
  return {
    id,
    name: id + ' · plan trace',
    color: ['#9333ea', '#a16207'][i],
    points: f.geometry.coordinates.map((xy, k) => ({ coordinate: xy as Coordinate, radiusM: 0, id: id + '-' + k })),
    template: { ...DEFAULT_TEMPLATE },
    vertical: [],
    overrides: [],
    engineering: createEngineeringDesign(),
  }
})
const data = read('context.geojson')
const background = data.features.filter((f: GeoJSON.Feature) =>
  ['existing-road', 'harvest'].includes(f.properties?.kind),
)
const results = []
for (const scenario of ['plan', 'public']) {
  const context = importContextGeoJson({
    type: 'FeatureCollection',
    features: [...read(scenario + '.geojson').features, ...background],
  })
  const project = parseProject({
    schema: 'pgmaps-road-project-v1',
    name: 'DK045 · ' + scenario + ' · screening only',
    terrain: {
      kind: 'geotiff',
      raster,
      resolutionM: 30,
      epsg: raster.epsg,
      name: raster.name,
      verticalReference: raster.verticalReference,
      sha256: raster.sha256,
    },
    settings: DEFAULT_ROAD_SETTINGS,
    activeAlignmentId: roads[0].id,
    alignments: roads,
    context,
    cables: [],
    drainage: { settings: DEFAULT_DRAINAGE_SETTINGS, records: [] },
  })
  const saved = serializeProject(project)
  const restored = parseProject(saved)
  writeFileSync(file(scenario + '.road.json'), saved)
  const layers = riparianPlan(restored.context)
  if (scenario === 'plan') {
    const reaches = restored.context.filter((f) => f.streamReach?.reserveM != null)
    assert.equal(reaches.length, 7)
    for (const f of reaches)
      assert.deepEqual(
        { reserveM: f.streamReach!.reserveM, managementM: f.streamReach!.managementM },
        RIPARIAN_WIDTHS[f.streamAssessment!.importedClass as RiparianClass],
      )
    for (const [symbol, n] of Object.entries({
      'S1–S4': 4,
      'S5–S6': 3,
      break: 2,
      drainage: 4,
      reserve: 1,
      management: 1,
    }))
      assert.equal(layers.features.filter((f) => f.properties?.symbol === symbol).length, n, symbol)
    writeFileSync(file('layers.geojson'), JSON.stringify(layers))
  }
  for (const road of restored.alignments) {
    const analysis = analyzeRoad(road, rasterSource(raster), restored.settings, restored.context, {
      watershed: { resolutionM: 30, settings: DEFAULT_DRAINAGE_SETTINGS },
    })
    const hits = analysis.streamScreen!.mapped
    const crossings = hits.map((h) => ({
      stationM: Math.round(h.chainage * 10) / 10,
      stream: h.name,
      coordinate: h.coordinate,
      source: h.importedClass ?? null,
      fish: h.fish,
      alternatives: h.alternatives,
      riparian: h.riparian,
    }))
    results.push({ scenario, road: road.id, crossings })
    console.log(
      scenario,
      road.id,
      crossings.map((h) => [h.stationM, h.stream, h.source]),
    )
    if (scenario === 'plan') {
      const dk1 = road.id === 'DK1'
      assert.deepEqual(
        hits.map((h) => h.importedClass),
        dk1 ? ['S6', 'S6'] : ['NCD'],
      )
      assert(hits.every((h) => h.fish === 'unresolved' && h.candidate === null))
      assert(hits.every((h, i) => Math.abs(h.chainage - (dk1 ? [362, 400] : [414])[i]) < 3))
    } else {
      assert.equal(hits.length, road.id === 'DK1' ? 0 : 1)
      assert(hits.every((h) => h.candidate === null && !h.importedClass))
    }
  }
}
writeFileSync(file('crossings.json'), JSON.stringify(results, null, 2))
