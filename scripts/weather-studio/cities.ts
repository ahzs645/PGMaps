/**
 * Rebuild the two Weather Studio offline areas on demand.
 *   node --import tsx scripts/weather-studio/cities.ts [original-source-directory]
 * The optional directory contains decompressed MVTs and original PNGs named
 * z_x_y.pbf or z_x_y.png and the city's pg-buildings.geojson query response.
 * Reject changed source bytes for this dated release.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import {
  MUNICIPAL_SOURCE,
  MUNICIPAL_LICENSE,
  MUNICIPAL_CREDIT,
  municipalBuildings,
  municipalBuildingsUrl,
} from '../../src/pages/dev-weather-studio/city/municipal'
import {
  CITY_CAPTURED,
  CITY_SITES,
  cityArchiveName,
  type CityArchive,
} from '../../src/pages/dev-weather-studio/city/sites'
import { cityTerrain } from '../../src/pages/dev-weather-studio/city/terrain'
import { CITY_N, CITY_SPAN } from '../../src/pages/dev-weather-studio/city/types'
import { parseCityVector } from '../../src/pages/dev-weather-studio/city/vector'

const vectorHost = 'https://tiles.openfreemap.org/planet/20261227_080001_pt/14/'
const terrainHost = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12/'
type Tile = [x: number, y: number, sha256: string]
const areas: Record<string, { vector: Tile[]; terrain: Tile }> = {
  Vancouver: {
    vector: [
      [2588, 5606, '0867cd08d6bd1530254ca2cc93586c0eb919fdb9b24edbcfc6f3165a38811e80'],
      [2588, 5607, 'c09166021cfaf48953d0eee09d86c7d1f3cac5fcf950af81a7df48bb94962397'],
      [2589, 5606, 'ad532656e6fa790a02e025b788d9e2f58cd3668ef3499eb179990a6698748474'],
      [2589, 5607, '0f8908cc04893e8f51a01ba06da754e8459034400fa46dd3dd9e85ca249ffe68'],
    ],
    terrain: [647, 1401, 'fec3de66433b1804a46adb9a4dc46e7ff98c74f274a717727eed372581a94545'],
  },
  'Prince George': {
    vector: [[2605, 5267, 'da5070644f2c4102ee2cce820a3c89101b9ee848187b16646ffa3f1d3341d67f']],
    terrain: [651, 1316, 'df7c2a7cb5de68adc3fd7de90909b9f14122ff7c8c1ba67710583ad2403ae8ba'],
  },
}

async function original(url: string, sha256: string, name = url.split('/').slice(-3).join('_')) {
  const folder = process.argv[2]
  let bytes: Uint8Array
  if (folder) bytes = readFileSync(join(folder, name))
  else {
    const response = await fetch(url, {
      headers: { 'User-Agent': 'PGMapsWeatherStudio/1.0 (+https://github.com/ahzs645/PGMaps)' },
      signal: AbortSignal.timeout(15000),
    })
    if (!response.ok) throw new Error(`${name} returned HTTP ${response.status}. Supply the original source directory.`)
    bytes = new Uint8Array(await response.arrayBuffer())
  }
  if (createHash('sha256').update(bytes).digest('hex') !== sha256) throw new Error('Unexpected source bytes in ' + name)
  return bytes
}

// Only five vector tiles (1.3 MiB uncompressed), one area at a time, up to
// four in parallel. Offline usage rules at https://openfreemap.org/tos/.
const output = new URL('../../public/weather-studio/cities/', import.meta.url)
const files = new Map<string, Uint8Array>()
for (const location of CITY_SITES) {
  const {
    vector,
    terrain: [x, y, sha256],
  } = areas[location.name]
  const sources = vector.map(([col, row]) => vectorHost + col + '/' + row + '.pbf')
  const tiles = await Promise.all(
    vector.map(async ([x, y, hash], i) => ({ x, y, data: await original(sources[i], hash) })),
  )
  const features = parseCityVector(location, tiles)
  if (!features.buildings.length || !features.roads.length) throw new Error('Incomplete city geometry.')
  const dem = terrainHost + x + '/' + y + '.png'
  const terrain = await cityTerrain(location, new AbortController().signal, async (url) => {
    if (url !== dem) throw new Error('The captured terrain no longer covers this city.')
    return new Response(new Uint8Array(await original(dem, sha256)))
  })
  const meta = { captured: CITY_CAPTURED, location, spanMetres: CITY_SPAN, cellsPerSide: CITY_N }
  if (location.name === 'Prince George') {
    // Keep municipal footprints independent. Never attach their heights
    // to OpenStreetMap buildings or carry a second copy of those outlines.
    features.buildings = []
    const query = municipalBuildingsUrl(location)
    const hash = 'da281748760de403a090801d86c9308f9eb559f954c5202f9a9ce0f8b8db288c'
    const buildings = await municipalBuildings(location, new AbortController().signal, async (url) => {
      if (url !== query) throw new Error('Unexpected municipal building query.')
      return new Response(new Uint8Array(await original(query, hash, 'pg-buildings.geojson')))
    })
    if (!buildings.length) throw new Error('Incomplete municipal building data.')
    const municipal = {
      ...meta,
      sources: [MUNICIPAL_SOURCE, query],
      licence: MUNICIPAL_LICENSE,
      attribution: MUNICIPAL_CREDIT,
      data: { credit: 'City of Prince George', buildings },
    }
    files.set(cityArchiveName(location, 'municipal'), gzipSync(JSON.stringify(municipal), { level: 9 }))
  }
  const vectors: CityArchive<typeof features> = {
    ...meta,
    sources,
    licence: 'https://opendatacommons.org/licenses/odbl/1-0/',
    data: features,
  }
  const heights = {
    ...meta,
    sources: [dem],
    licence: 'https://github.com/tilezen/joerd/blob/master/docs/attribution.md',
    data: { ...terrain, elevation: Array.from(terrain.elevation) },
  }
  files.set(cityArchiveName(location, 'osm'), gzipSync(JSON.stringify(vectors), { level: 9 }))
  files.set(cityArchiveName(location, 'terrain'), gzipSync(JSON.stringify(heights), { level: 9 }))
}

// Validate both areas before replacing any files. Never mix the ODbL vector
// derivative and the independently sampled DEM in a single database.
mkdirSync(output, { recursive: true })
for (const [filename, bytes] of files) {
  writeFileSync(new URL(filename, output), bytes)
  console.log(filename, bytes.length)
}
