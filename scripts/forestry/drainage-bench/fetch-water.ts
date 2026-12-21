/**
 * Add the water-feature bench's extra layers to tile folders `fetch-inputs.ts` already made: FWA
 * wetland, lake and river polygons, and PSCIS field assessments (culverts and other crossing
 * structures a crew visited). Run once per folder; the box is the DEM's own.
 *
 *   node --import tsx scripts/forestry/drainage-bench/fetch-water.ts <tile dir>...
 *
 * PSCIS records carry stream, road, crew, consultant and company names: only the point and the
 * measured fields the bench reads are requested, never a name.
 */
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { initWhitebox } from './whitebox'

const WFS = 'https://openmaps.gov.bc.ca/geo/pub/wfs'
const LAYERS = {
  wetlands: { typeName: 'WHSE_BASEMAPPING.FWA_WETLANDS_POLY', properties: 'GEOMETRY,AREA_HA' },
  lakes: { typeName: 'WHSE_BASEMAPPING.FWA_LAKES_POLY', properties: 'GEOMETRY,AREA_HA' },
  rivers: { typeName: 'WHSE_BASEMAPPING.FWA_RIVERS_POLY', properties: 'GEOMETRY,AREA_HA' },
  pscis: {
    typeName: 'WHSE_FISH.PSCIS_ASSESSMENT_SVW',
    properties:
      'GEOMETRY,CURRENT_CROSSING_TYPE_CODE,DOWNSTREAM_CHANNEL_WIDTH,STREAM_SLOPE,FISH_OBSERVED_IND,ASSESSMENT_DATE',
  },
} as const

const dirs = process.argv.slice(2)
assert(dirs.length, 'Usage: fetch-water.ts <tile dir>...')
const wb = await initWhitebox()
for (const dir of dirs) {
  const reader = new wb.GeoTiffReader(new Uint8Array(await readFile(path.join(dir, 'dem.tif'))))
  const [w, s, e, n] = Array.from(reader.bounds_lonlat() as Float64Array)
  const box = [w - 0.001, s - 0.001, e + 0.001, n + 0.001].map((v) => v.toFixed(6)).join(',')
  const counts: string[] = []
  for (const [key, layer] of Object.entries(LAYERS)) {
    const url = new URL(WFS)
    for (const [k, v] of Object.entries({
      service: 'WFS',
      version: '2.0.0',
      request: 'GetFeature',
      typeName: layer.typeName,
      outputFormat: 'application/json',
      srsName: 'EPSG:4326',
      CQL_FILTER: `BBOX(GEOMETRY,${box},'EPSG:4326')`,
      propertyName: layer.properties,
      count: '20000',
    }))
      url.searchParams.set(k, v)
    const response = await fetch(url)
    assert(response.ok, `${key}: ${response.status}`)
    const json = (await response.json()) as { features: unknown[] }
    await writeFile(path.join(dir, `${key}.geojson`), JSON.stringify(json))
    counts.push(`${key} ${json.features.length}`)
  }
  console.error(`${path.basename(dir)}: ${counts.join(', ')}`)
}
