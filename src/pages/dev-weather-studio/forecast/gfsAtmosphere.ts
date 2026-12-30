import { readWorker } from './native'
import { GFS_ATMOSPHERE_PROVIDER, GFS_INTERVAL, GFS_STEPS, HOUR } from './nativeGrid'
import type { ForecastAtmosphere, ForecastGrid, ForecastRun } from './types'

const MAX_NODES = 40_000

/** A single 60–63 layer volume and its RGBA texture occupy up to 12.6 MB at this cap.
 * The full global GRIB messages cost the same to download for every region. */
export function gfsAtmosphereReason(run: ForecastRun): string | undefined {
  const { model, issuedAt, stepHours, times, grid } = run
  if (model !== 'gfs_native') return 'Choose the NOAA GFS 0.5° grid first.'
  if (
    issuedAt == null ||
    !Number.isSafeInteger(issuedAt) ||
    issuedAt % (6 * HOUR) !== 0 ||
    stepHours !== GFS_INTERVAL ||
    times.length !== GFS_STEPS ||
    !run.availableFields.includes('pressure') ||
    times.some((time, index) => {
      const lead = (time - issuedAt) / HOUR
      return !(lead > 0 && lead <= 36 && lead % GFS_INTERVAL === 0 && time === times[0] + index * stepHours * HOUR)
    })
  )
    return 'Reload the NOAA GFS grid to identify the forecast cycle.'
  const { west, east, north, south, width, height } = grid
  if (
    ![west, east, north, south].every((v) => Number.isInteger(v * 2)) ||
    !(west >= -180 && west < east && east <= 180 && south >= -85 && south < north && north <= 85) ||
    width !== 1 + 2 * (east - west) ||
    height !== 1 + 2 * (north - south)
  )
    return 'Reload a regular NOAA GFS 0.5° grid for this area.'
  if (width * height > MAX_NODES)
    return 'Zoom in and reload a smaller area for 3D (up to ' + MAX_NODES.toLocaleString('en-US') + ' grid points).'
}

function sameGrid(a: ForecastGrid, b: ForecastGrid) {
  return (
    a.width === b.width &&
    a.height === b.height &&
    a.west === b.west &&
    a.east === b.east &&
    a.south === b.south &&
    a.north === b.north
  )
}

/** Changing the 2D field or wind level need not invalidate a matching 3D snapshot. */
export function matchesGfsAtmosphere(run: ForecastRun, index: number, profile: ForecastAtmosphere): boolean {
  return (
    run.model === 'gfs_native' &&
    profile.provider === GFS_ATMOSPHERE_PROVIDER &&
    run.issuedAt != null &&
    profile.issuedAt === run.issuedAt &&
    profile.time === run.times[index] &&
    sameGrid(run.grid, profile.grid)
  )
}

/** Only called for a user-selected valid time. Keep the map cycle across publication boundaries. */
export async function loadGfsAtmosphere(
  run: ForecastRun,
  index: number,
  signal?: AbortSignal,
): Promise<ForecastAtmosphere> {
  signal?.throwIfAborted()
  const reason = gfsAtmosphereReason(run)
  if (reason) throw new Error(reason)
  if (!Number.isInteger(index) || index < 0 || index >= run.times.length)
    throw new RangeError('Choose an available NOAA GFS forecast time.')
  const frame = run.frame(index)
  const pressure = frame.fields.pressure
  const { grid, issuedAt: issued } = run
  if (
    issued == null ||
    frame.time !== run.times[index] ||
    !sameGrid(frame.grid, grid) ||
    pressure.length !== grid.width * grid.height ||
    !pressure.every(Number.isFinite)
  )
    throw new Error('The NOAA GFS surface fields do not match the selected time and area.')
  const result = await readWorker({ issued, grid, lead: (frame.time - issued) / HOUR }, signal)
  signal?.throwIfAborted()
  if (!('profile' in result)) throw new Error('The NOAA GFS profile is incomplete.')
  const profile = { ...result.profile, pressure }
  if (!matchesGfsAtmosphere(run, index, profile)) throw new Error('The NOAA GFS profile does not match this forecast.')
  return profile
}
