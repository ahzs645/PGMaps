/* global fetch, process, Buffer, URL, console */
// Build the small offline reference map used by the weather replays.
// Run with node scripts/weather-studio/basemap.mjs [local Natural Earth ZIP directory].
// Natural Earth, public domain. https://www.naturalearthdata.com/about/terms-of-use/
import { readFile, writeFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import shp from 'shpjs'
import { simplify, truncate } from '@turf/turf'

async function dataset(name, hash) {
  const path = 'ne_' + name + '.zip'
  const local = process.argv[2]
  let bytes
  if (local) bytes = await readFile(local + '/' + path)
  else {
    const response = await fetch('https://naturalearth.s3.amazonaws.com/' + name.slice(0, 3) + '_cultural/' + path)
    if (!response.ok) throw Error(path + ' returned HTTP ' + response.status)
    bytes = Buffer.from(await response.arrayBuffer())
  }
  if (createHash('sha256').update(bytes).digest('hex') !== hash)
    throw Error('Review changed archive before using ' + path)
  return (await shp(bytes)).features
}

const land = await dataset('50m_admin_0_countries', '5fed433373581fa648920435f937d95f2d3c0200e067409c6478dcdf1b853139')
const lines = await dataset(
  '50m_admin_1_states_provinces_lines',
  '464e762020d198257a07f5f62eb7cbfc287fccbc0a6db788d8068b49844d951e',
)
const cities = await dataset(
  '10m_populated_places_simple',
  '2963ee08f7743f13f37d5243acd77a2f7a510e26a36c7e04b920f1b381f2b251',
)

const reduce = (feature) => {
  const simple = simplify(feature, { tolerance: 0.028, highQuality: true })
  return { type: 'Feature', properties: {}, geometry: truncate(simple, { precision: 3 }).geometry }
}

const places = cities.flatMap(({ properties: p, geometry }) => {
  const focus = p.adm0_a3 === 'CAN' && p.name === 'Prince George'
  const rank = focus ? 1 : p.scalerank
  if (rank > 6 && p.pop_max < 100000 && p.adm0_a3 !== 'CAN' && p.adm0_a3 !== 'USA') return []
  return [{ type: 'Feature', properties: { name: p.name, rank }, geometry: truncate(geometry, { precision: 3 }) }]
})

const basemap = { land: land.map(reduce), lines: lines.map(reduce), places }
const bytes = gzipSync(JSON.stringify(basemap), { level: 9 })
await writeFile(new URL('../../src/pages/dev-weather-studio/context.json.gz', import.meta.url), bytes)
console.log('Natural Earth reference map', bytes.length, 'bytes,', places.length, 'places')
