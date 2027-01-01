/**
 * Regenerate the app-owned Hurricane Milton radar case, outside the site build.
 *
 *   npx tsx scripts/weather-studio/milton-radar.ts [folder-of-original-files]
 *
 * With no folder, downloads ~77 MB of NOAA NEXRAD Level II from Unidata.
 * Retains only the compact replay. Uses the browser's Level II decoder and
 * gridder, with the same packing as radar-replay.ts.
 */
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import clouds from '../../src/pages/dev-weather-studio/imagery/milton-clouds.json'
import { decodeLevel2 } from '../../src/pages/dev-weather-studio/radar-volume/decode'
import { gridReflectivity } from '../../src/pages/dev-weather-studio/radar-volume/grid'
import type { RadarGrid } from '../../src/pages/dev-weather-studio/radar-volume/types'
import { RANGE_FOLDED } from '../../src/pages/dev-weather-studio/radar-volume/velocity'

const replays = new URL('../../vendor/bcdatamapper/datascrapers/weather-replays/output/', import.meta.url)
const folder = new URL('../../src/pages/dev-weather-studio/radar-volume/', import.meta.url)
const source = 'https://unidata-nexrad-level2.s3.amazonaws.com/2024/10/09/KTBW/'
// Message 31 RVOL station elevation (m MSL) plus feedhorn height (m AGL).
// Independently verified in all three original volumes with MetPy Level2File.
const antennaMetresASL = 12 + 24
const grid: RadarGrid = {
  width: 144,
  height: 136,
  depth: 45,
  bottomKm: 0,
  topKm: 18,
  bounds: [-84.3, 26.1, -81.45, 28.44],
}
// Counts independently checked with MetPy and PyProj by forward-projecting
// each tilt. Preserve missing gates, including the unsampled cone overhead.
const scans = [
  {
    start: '19:15:36.692',
    end: '19:22:47.481',
    cloud: '19:10',
    returns: 420970,
    velocities: 14934,
    sha256: '220c6dd56535a921d5baebcfc5f35b90766ea75d09b42ff5fc1ecf1c88d03a8d',
  },
  {
    start: '19:22:56.341',
    end: '19:30:06.280',
    cloud: '19:20',
    returns: 417336,
    velocities: 14879,
    sha256: '74cb89478d62c431d94be31681eb172d7ee990949e548944bcd37bf192cf82b6',
  },
  {
    start: '19:37:32.795',
    end: '19:44:42.545',
    cloud: '19:30',
    returns: 416319,
    velocities: 14738,
    sha256: '917055e3cdee137c51804c293edaf70d2fe17769c1230661d98370cf7c1bfc9f',
  },
]

async function original(filename: string) {
  if (process.argv[2]) return readFile(join(process.argv[2], filename))
  const response = await fetch(source + filename, { signal: AbortSignal.timeout(90_000) })
  if (!response.ok) throw new Error(`${filename} returned HTTP ${response.status}`)
  return new Uint8Array(await response.arrayBuffer())
}

const frames = []
const records = []
const doppler = []
const plane = grid.width * grid.height
for (const { start, end, cloud, sha256, returns, velocities } of scans) {
  const filename = `KTBW20241009_${start.slice(0, 8).replace(/:/g, '')}_V06`
  const bytes = await original(filename)
  if (createHash('sha256').update(bytes).digest('hex') !== sha256) throw new Error(`Unexpected bytes in ${filename}`)
  const scan = await decodeLevel2(new Blob([bytes]))
  const { data, site, time, endTime, radar, elevations, velocity } = gridReflectivity(scan, grid)
  if (site !== 'KTBW' || time !== `2024-10-09T${start}Z` || endTime !== `2024-10-09T${end}Z`) {
    throw new Error(`Unexpected station or radar acquisition interval in ${filename}`)
  }
  // Pair by first radar radial inside a GOES full-disk scan. Neither product
  // is instantaneous. Preserve both acquisition intervals for presentation.
  const cloudTime = `2024-10-09T${cloud}:00.000Z`
  const match = clouds.frames.find((frame) => frame.time === cloudTime)
  if (!match || !(Date.parse(match.startTime) <= Date.parse(time) && Date.parse(time) <= Date.parse(match.endTime))) {
    throw new Error(`Missing overlapping GOES-16 acquisition for ${filename}`)
  }
  const [w, s, e, n] = match.bounds
  const [west, south, east, north] = grid.bounds
  if (!(w <= west && s <= south && east <= e && north <= n)) {
    throw new Error(`GOES-16 scan does not cover ${filename}`)
  }
  if (
    !velocity ||
    elevations?.length !== 14 ||
    data.reduce((n, value) => n + Number(value > 1), 0) !== returns ||
    velocity.data.reduce((n, value) => n + Number(value > RANGE_FOLDED), 0) !== velocities
  ) {
    throw new Error(`Unexpected reflectivity or Doppler coverage in ${filename}`)
  }
  // One first difference in z, modulo 256, and a separate low Doppler plane.
  for (let i = data.length - 1; i >= plane; i--) data[i] -= data[i - plane]
  records.push(data)
  const { data: speeds, ...metadata } = velocity
  const encoded = Buffer.alloc(speeds.length * 2)
  for (let i = 0; i < speeds.length; i++) encoded.writeInt16LE(speeds[i], i * 2)
  doppler.push(encoded)
  frames.push({ filename, sha256, time, endTime, cloudTime, radar, elevations, velocity: metadata })
}
const pack = gzipSync(Buffer.concat([...records, ...doppler]), { level: 9 })
const info = { source, site: 'KTBW', antennaMetresASL, grid, frames }
await writeFile(new URL('milton-radar.bin', replays), pack)
await writeFile(new URL('milton-radar.json', folder), JSON.stringify(info, null, 2) + '\n')
console.log(`Milton replay • ${frames.length} volumes • ${pack.length} bytes`)
