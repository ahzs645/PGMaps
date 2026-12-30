import { replayUrl } from '../replays'
import { fetchBytes } from '@/lib/fetchJson'
import manifest from './interior.json'
import { nativeSlices } from './native'
import { buildRun } from './run'
import { INTERIOR_FIELDS, INTERIOR_WIND_LEVELS, type ForecastAtmosphere, type ForecastRun } from './types'

const ARCHIVE = replayUrl('hrdps-interior.bin.gz')
const SURFACE = ['terrain', 'surfacePressure', 'temperature', 'humidity', 'u', 'v', 'pressure'] as const
const UPPER = ['height', 'humidity', 'u', 'v'] as const
const INVALID = 'The Prince George HRDPS archive is incomplete or does not match this version.'
const { grid, levels, times, issuedAt, sourceUrl } = manifest
const cells = grid.width * grid.height
const size = 2 * cells * times.length * (SURFACE.length + UPPER.length * levels.length)

// The manifest ships with the page, the compressed asset separately. Match
// the uncompressed bytes, even on hosts that already apply Content-Encoding.
function crc32(bytes: Uint8Array) {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let value = i
    for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0)
    table[i] = value
  }
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ table[(crc ^ bytes[i]) & 255]
  return (crc ^ 0xffffffff) >>> 0
}

/** Signed little-endian 16-bit planes, west to east from the northern row.
 * Each time starts with near-surface fields, then one set per pressure level. */
export function decodeInterior(bytes: Uint8Array): ForecastRun {
  if (
    manifest.format !== 1 ||
    manifest.surface.join() !== SURFACE.join() ||
    manifest.upper.join() !== UPPER.join() ||
    bytes.byteLength !== size ||
    crc32(bytes) !== manifest.crc32
  )
    throw new Error(INVALID)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let pos = 0
  function read<K extends keyof typeof manifest.divisors>(keys: readonly K[]): Record<K, Float32Array> {
    const result = {} as Record<K, Float32Array>
    for (const key of keys) {
      const plane = new Float32Array(cells)
      const divisor = manifest.divisors[key]
      for (let i = 0; i < cells; i++, pos += 2) {
        const raw = view.getInt16(pos, true)
        plane[i] = raw === manifest.missing ? NaN : raw / divisor
      }
      result[key] = plane
    }
    return result
  }

  const columns = times.map((time): ForecastAtmosphere => {
    const surface = read(SURFACE)
    const profile = levels.map((level) => {
      const { height, u, v, humidity } = read(UPPER)
      // Native samples have already been masked before resampling. Require
      // positive clearance again after packing and rounding to whole metres.
      for (let i = 0; i < cells; i++) {
        if (!(surface.surfacePressure[i] > level && height[i] > surface.terrain[i])) {
          u[i] = v[i] = height[i] = humidity[i] = NaN
        } else if (!Number.isFinite(u[i] + v[i])) {
          u[i] = v[i] = NaN
        }
      }
      return { level, height, humidity, u, v }
    })
    return { grid, time, issuedAt, provider: 'ECCC HRDPS', sourceUrl, ...surface, levels: profile }
  })

  // Reuse the arrays in both displays. Only the map's supported subset of
  // heights is selectable there. The 3D volume receives all 14 levels.
  const slices = nativeSlices(grid, 'surface', times, columns)
  slices.forEach((slice, i) => {
    const column = columns[i]
    slice.humidityByLevel = { surface: column.humidity }
    for (const level of INTERIOR_WIND_LEVELS) {
      if (level === 'surface') continue
      const field = column.levels.find((plane) => plane.level === level)
      if (!field) throw new Error(INVALID)
      slice.winds[level] = { u: field.u, v: field.v }
      slice.humidityByLevel[level] = field.humidity
    }
  })
  const run = buildRun(
    {
      model: 'hrdps_replay',
      grid,
      stepHours: 3,
      currentIndex: 1,
      availableFields: [...INTERIOR_FIELDS],
      availableLevels: [...INTERIOR_WIND_LEVELS],
      attribution: manifest.attribution + ' · 29 Dec 2026 00 UTC run · 121×97 samples',
      sourceUrl,
    },
    slices,
  )
  return {
    ...run,
    atmosphere(index) {
      const column = columns[index]
      if (!column) throw new RangeError('Atmosphere outside the available forecast time range.')
      return column
    },
  }
}

/** Read only on selection. A failed archive never triggers a live request. */
export async function loadInterior(signal?: AbortSignal): Promise<ForecastRun> {
  signal?.throwIfAborted()
  const { bytes } = await fetchBytes(ARCHIVE, signal)
  signal?.throwIfAborted()
  if (bytes[0] !== 31 || bytes[1] !== 139) return decodeInterior(bytes)
  if (typeof DecompressionStream === 'undefined') throw new Error('The HRDPS replay needs a browser with gzip support.')
  const input = new Response(bytes as BodyInit)
  const raw = await new Response(input.body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  signal?.throwIfAborted()
  return decodeInterior(new Uint8Array(raw))
}
