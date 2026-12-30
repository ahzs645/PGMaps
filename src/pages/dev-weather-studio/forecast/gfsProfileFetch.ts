import { decodeGfs, type GfsField, type GfsStep } from './grib'
import { getBytes, gfsAddress, indexLookup, INDEX_LIMIT, LOAD_LIMIT, parallel } from './nativeFetch'
import {
  GFS_ATMOSPHERE_LEVELS,
  GFS_ATMOSPHERE_PROVIDER,
  HOUR,
  type GfsAtmosphereData,
  type GfsAtmosphereRequest,
} from './nativeGrid'
import { GFS_SOURCE } from './types'

const INVALID = 'NOAA did not publish the required pressure levels or surface records for this time.'

/** Worker only. One index, four near-surface ranges and two ranges per level.
 * A single byte range spans HGT–TMP–RH. Skip the intervening TMP record. */
export async function fetchGfsProfile(request: GfsAtmosphereRequest): Promise<GfsAtmosphereData> {
  const { issued, lead, grid } = request
  const { stamp, url } = gfsAddress(issued, lead)
  const controller = new AbortController()
  const { signal } = controller
  try {
    const index = await getBytes(url + '.idx', signal)
    const find = indexLookup(new TextDecoder().decode(index), stamp, lead)
    let bytes = INDEX_LIMIT
    const jobs: (() => Promise<void>)[] = []
    function group<K extends GfsField>(level: GfsStep['level'], ...records: [string, K | null][]) {
      const parts = records.map(([name, field]) => {
        const span = find(name)
        if (!span) throw new Error(INVALID)
        return { ...span, field }
      })
      const start = parts[0].start
      let length = 0
      for (const part of parts) {
        if (part.start !== start + length) throw new Error(INVALID)
        length += part.length
      }
      bytes += length
      const values = {} as Record<K, Float32Array>
      jobs.push(async () => {
        const raw = await getBytes(url, signal, { start, length })
        for (const part of parts) {
          if (!part.field) continue
          const message = new DataView(raw, part.start - start, part.length)
          values[part.field] = decodeGfs(message, part.field, { ...request, level })
        }
      })
      return values
    }
    const ground = group('surface', ['PRES:surface', 'surfacePressure'], ['HGT:surface', 'height'])
    const air = group('surface', ['TMP:2 m above ground', 'temperature'])
    const moisture = group('surface', ['RH:2 m above ground', 'humidity'])
    const surface = group('surface', ['UGRD:10 m above ground', 'u'], ['VGRD:10 m above ground', 'v'])
    const planes = GFS_ATMOSPHERE_LEVELS.map((level) => {
      const suffix = ':' + level + ' mb'
      const moist = group(level, ['HGT' + suffix, 'height'], ['TMP' + suffix, null], ['RH' + suffix, 'humidity'])
      const wind = group(level, ['UGRD' + suffix, 'u'], ['VGRD' + suffix, 'v'])
      return { level, moist, wind }
    })
    if (bytes > LOAD_LIMIT) throw new Error('This GFS profile exceeds the 14 MiB transfer limit.')
    await parallel(jobs, (job) => job())

    const { height: terrain, surfacePressure } = ground
    const { temperature } = air
    const { humidity } = moisture
    const levels = planes.map(({ level, moist, wind }) => ({ level, ...moist, ...wind }))
    for (let i = 0; i < terrain.length; i++) {
      surfacePressure[i] /= 100
      temperature[i] -= 273.15
      // Require both pressure and height to put a sample above this site's
      // model terrain. Preserve the gaps for vertical RH and wind sampling.
      for (const plane of levels) {
        if (!(surfacePressure[i] > plane.level && plane.height[i] > terrain[i])) {
          plane.height[i] = plane.humidity[i] = plane.u[i] = plane.v[i] = NaN
        }
      }
    }
    return {
      grid,
      issuedAt: issued,
      time: issued + lead * HOUR,
      provider: GFS_ATMOSPHERE_PROVIDER,
      sourceUrl: GFS_SOURCE,
      terrain,
      surfacePressure,
      temperature,
      humidity,
      ...surface,
      levels,
    }
  } finally {
    controller.abort()
  }
}
