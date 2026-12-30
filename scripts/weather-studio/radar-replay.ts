/**
 * Regenerate the app-owned El Reno case study, outside the site build.
 *
 *   npx tsx scripts/weather-studio/radar-replay.ts [folder-of-original-files]
 *
 * Without a folder, downloads nine NOAA NEXRAD Level II archives (~97 MB)
 * from Unidata. Source files are never written into the app. This uses exactly
 * the same message parser and gridder as the browser's local-file reader.
 */
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { gzipSync, gunzipSync } from 'node:zlib'
import { parseLevel2 } from '../../src/pages/dev-weather-studio/radar-volume/level2'
import { gridReflectivity } from '../../src/pages/dev-weather-studio/radar-volume/grid'
import type { RadarGrid } from '../../src/pages/dev-weather-studio/radar-volume/types'

const replays = new URL('../../vendor/bcdatamapper/datascrapers/weather-replays/output/', import.meta.url)
const folder = new URL('../../src/pages/dev-weather-studio/radar-volume/', import.meta.url)
const source = 'https://unidata-nexrad-level2.s3.amazonaws.com/2013/05/31/KTLX/'
const scans = ['231434', '231911', '232345', '232823', '233259', '233734', '234209', '234645', '235120']
const grid: RadarGrid = {
  width: 112,
  height: 112,
  depth: 45,
  bottomKm: 0,
  topKm: 18,
  bounds: [-98.46, 35.1, -97.47, 35.9],
}

async function original(filename: string) {
  if (process.argv[2]) return readFile(join(process.argv[2], filename))
  const response = await fetch(source + filename)
  if (!response.ok) throw new Error(`${filename} returned HTTP ${response.status}`)
  return new Uint8Array(await response.arrayBuffer())
}

const frames = []
const records = []
const doppler = []
for (const start of scans) {
  const filename = `KTLX20130531_${start}_V06.gz`
  const scan = parseLevel2(gunzipSync(await original(filename)))
  const { data, site, time, endTime, radar, elevations, velocity } = gridReflectivity(scan, grid)
  if (site !== 'KTLX' || !time.startsWith('2013-05-31T' + start.match(/../g)!.join(':'))) {
    throw new Error(`Unexpected station or timestamp for ${filename}`)
  }
  // A first difference along z improves gzip compression without discarding
  // weak echoes or precision. Uint8Array wraps and unwraps modulo 256.
  const plane = grid.width * grid.height
  for (let i = data.length - 1; i >= plane; i--) data[i] -= data[i - plane]
  records.push(data)
  if (!velocity) throw new Error('Missing low velocity sweep in ' + filename)
  const { data: speeds, ...metadata } = velocity
  const encoded = Buffer.alloc(speeds.length * 2)
  for (let i = 0; i < speeds.length; i++) encoded.writeInt16LE(speeds[i], i * 2)
  doppler.push(encoded)
  frames.push({
    filename,
    time,
    endTime,
    radar,
    elevations,
    velocity: metadata,
  })
}
// All 3D reflectivity frames, followed by one little-endian Int16
// low-tilt radial velocity plane per frame. Both products are lossless.
const pack = gzipSync(Buffer.concat([...records, ...doppler]), { level: 9 })
const info = { source, site: 'KTLX', grid, frames }
await writeFile(new URL('el-reno.bin', replays), pack)
await writeFile(new URL('el-reno.json', folder), JSON.stringify(info, null, 2) + '\n')
console.log(`El Reno replay • ${frames.length} volumes • ${pack.length} bytes`)
