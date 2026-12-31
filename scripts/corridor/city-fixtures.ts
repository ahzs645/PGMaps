/**
 * Compile a display grid from the four City Open Data services in memory.
 *   node --import tsx scripts/corridor/city-fixtures.ts --refresh
 *   node --import tsx scripts/corridor/city-fixtures.ts --check
 *
 * Contains information licensed under the Open Government License – City of Prince George.
 * Only sheet totals and occupied 25 m cells leave the compiler. No intermediate files.
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { readArcgisLayer } from '../../vendor/bcdatamapper/datascrapers/lib/arcgis-layer.mjs'
import { fromGeo, toGeo } from '../../src/pages/dev-corridor/city/cityModel'
import {
  cellSize,
  fixtureGrid,
  fixtureKinds,
  fixtureMarkers,
  readFixtures,
  type FixtureKind,
  type FixtureSheet,
} from '../../src/pages/dev-corridor/city/fixtures'
import type { CityData } from '../../src/pages/dev-corridor/city/sceneData'

const base = 'https://services2.arcgis.com/CnkB6jCzAsyli34z/arcgis/rest/services/OpenData_'
const datasets: Record<FixtureKind, string[]> = {
  hydrants: ['WaterInfrastructure/FeatureServer/115'],
  catchBasins: ['StormInfrastructure/FeatureServer/1'],
  covers: ['SanitaryInfrastructure/FeatureServer/10', 'StormInfrastructure/FeatureServer/7'],
}
const dir = resolve(import.meta.dirname, '../../vendor/bcdatamapper/datascrapers/corridor/output/city-8km')
const out = join(dir, 'fixtures/surface.json')
const { origin, bounds, asOf }: CityData = JSON.parse(readFileSync(join(dir, 'downtown.json'), 'utf8'))
const frame = { origin, bounds, asOf }
const grid = fixtureGrid(bounds)
const [west, north, east, south] = bounds
const [minLon, maxLat] = toGeo([west, north], origin)
const [maxLon, minLat] = toGeo([east, south], origin)

async function summarize(kind: FixtureKind) {
  const cells = new Set<number>()
  let records = 0
  for (const path of datasets[kind]) {
    const result = await readArcgisLayer(base + path, {
      name: kind,
      pageSize: 2000,
      params: {
        geometry: [minLon, minLat, maxLon, maxLat].join(','),
        geometryType: 'esriGeometryEnvelope',
        spatialRel: 'esriSpatialRelIntersects',
        inSR: '4326',
        outSR: '4326',
        returnGeometry: 'true',
        returnZ: 'false',
        returnM: 'false',
        f: 'json',
        // An empty field list can return an identifier. Request a constant instead.
        outFields: '1 AS unit',
      },
      fetch: (url: string, init: RequestInit) => fetch(url, { ...init, signal: AbortSignal.timeout(45000) }),
    })
    if (result.geometryType !== 'esriGeometryPoint' || result.spatialReference?.wkid !== 4326) {
      throw Error('Unexpected City point reference for ' + kind)
    }
    const before = records
    for (const { geometry, attributes } of result.features) {
      if (
        attributes?.unit !== 1 ||
        Object.keys(attributes).length !== 1 ||
        !Number.isFinite(geometry?.x) ||
        !Number.isFinite(geometry?.y)
      ) {
        throw Error('Unexpected City point response for ' + kind)
      }
      const cell = grid.cell(fromGeo([geometry.x, geometry.y], origin))
      if (cell === null) continue
      ++records
      cells.add(cell)
    }
    if (records === before) throw Error('Empty City fixture input for ' + kind)
  }
  return { records, cells: [...cells].sort((a, b) => a - b) }
}

const refresh = process.argv.includes('--refresh')
if (refresh && process.argv.includes('--check')) throw Error('Choose either --check or --refresh.')
let sheet: FixtureSheet
if (refresh) {
  const layers = {} as FixtureSheet['layers']
  for (const kind of fixtureKinds) layers[kind] = await summarize(kind)
  sheet = readFixtures(frame, { ...frame, checked: new Date().toISOString().slice(0, 10), step: cellSize, layers })
  // A composite sheet has no single feature count. Check each category independently.
  if (existsSync(out) && !process.argv.includes('--allow-drop')) {
    const previous: FixtureSheet = JSON.parse(readFileSync(out, 'utf8'))
    for (const kind of fixtureKinds) {
      const a = previous.layers[kind],
        b = sheet.layers[kind]
      if (b.records < a.records * 0.8 || b.cells.length < a.cells.length * 0.8) {
        throw Error('Large drop in ' + kind + '. Check the City inventory before using --allow-drop.')
      }
    }
  }
  writeFileSync(out + '.tmp', JSON.stringify(sheet) + '\n')
  renameSync(out + '.tmp', out)
} else {
  sheet = readFixtures(frame, JSON.parse(readFileSync(out, 'utf8')))
}
for (const kind of fixtureKinds) {
  const layer = sheet.layers[kind]
  console.log(kind, layer.records, 'records in', layer.cells.length, 'occupied cells')
}
console.log(fixtureMarkers(sheet).length, 'symbols across all three categories')
