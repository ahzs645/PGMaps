import { forecastGrids } from './cache'
import {
  GFS_INTERVAL,
  GFS_STEPS,
  HOUR,
  nativeRequest,
  type GfsAtmosphereRequest,
  type NativeJob,
  type NativeReply,
  type NativeRequest,
  type NativeResult,
  type NativeSlice,
} from './nativeGrid'
import { buildRun, type ForecastSlice } from './run'
import {
  GFS_SOURCE,
  NATIVE_FIELDS,
  WIND_LEVELS,
  type ForecastBounds,
  type ForecastGrid,
  type ForecastRun,
  type NativeField,
  type WindLevel,
} from './types'

/** Use one shared no-data array for the quantities this source does not request.
 * An unavailable wind level must never show vectors from the previous selection. */
export function nativeSlices(
  grid: ForecastGrid,
  level: WindLevel,
  times: number[],
  data: Omit<NativeSlice, 'ranges'>[],
): ForecastSlice[] {
  const missing = new Float32Array(grid.width * grid.height).fill(NaN)
  const unloaded = { u: missing, v: missing, speed: missing }
  const winds = Object.fromEntries(WIND_LEVELS.map((id) => [id, unloaded])) as ForecastSlice['winds']
  const cloudLayers = { low: missing, mid: missing, high: missing }
  return data.map(
    ({ pressure, u, v, temperature, humidity }, i): ForecastSlice => ({
      time: times[i],
      winds: { ...winds, [level]: { u, v } },
      fields: {
        pressure,
        pressureAnomaly: missing,
        ivt: missing,
        temperature: temperature ?? missing,
        apparent: missing,
        humidity: humidity ?? missing,
        cloud: missing,
        precipitation: missing,
        rain: missing,
        snow: missing,
        cape: missing,
        gust: missing,
      },
      cloudLayers,
    }),
  )
}

export function nativeRun(request: NativeRequest, data: NativeSlice[]): ForecastRun {
  const { grid, level, issued, firstLead } = request
  if (data.length !== GFS_STEPS) throw new Error('The NOAA GFS forecast is incomplete.')
  const times = data.map((_, i) => issued + (firstLead + i * GFS_INTERVAL) * HOUR)
  const stamp = new Date(issued).toISOString().slice(0, 13).replace('T', ' ')
  return buildRun(
    {
      model: 'gfs_native',
      grid,
      issuedAt: issued,
      stepHours: GFS_INTERVAL,
      currentIndex: 1,
      availableFields: ['pressure', 'wind', ...NATIVE_FIELDS.filter((field) => data.every((slice) => slice[field]))],
      availableLevels: [level],
      attribution: 'NOAA / NCEP GFS 0.5° · ' + stamp + ' UTC run',
      sourceUrl: GFS_SOURCE,
    },
    nativeSlices(grid, level, times, data),
  )
}

export async function readWorker(request: NativeJob | GfsAtmosphereRequest, signal?: AbortSignal) {
  signal?.throwIfAborted()
  const worker = new Worker(new URL('./native.worker.ts', import.meta.url), { type: 'module' })
  let abort: () => void
  let timeout: ReturnType<typeof setTimeout>
  const result = new Promise<NativeResult>((resolve, reject) => {
    abort = () => reject(signal?.reason)
    signal?.addEventListener('abort', abort, { once: true })
    timeout = setTimeout(() => reject(new Error('NOAA GFS took too long to respond. Try again later.')), 90_000)
    worker.onerror = () => reject(new Error('Could not open the NOAA GFS reader.'))
    worker.onmessage = ({ data }: MessageEvent<NativeReply>) => {
      if ('error' in data) reject(new Error(data.error))
      else resolve(data)
    }
    worker.postMessage(request)
  })
  try {
    return await result
  } finally {
    worker.terminate()
    clearTimeout(timeout!)
    signal?.removeEventListener('abort', abort!)
  }
}

export async function loadNative(
  bounds: ForecastBounds,
  level: WindLevel,
  signal?: AbortSignal,
  force = false,
  field?: NativeField,
) {
  signal?.throwIfAborted()
  const grids = forecastGrids()
  const request = nativeRequest(bounds, level, Date.now())
  // The key rolls at each new publication window and nearest 3-hour step.
  const key = JSON.stringify(request)
  if (force || grids.native?.key !== key) {
    grids.native = undefined
    const result = await readWorker(request, signal)
    signal?.throwIfAborted()
    if (!('slices' in result)) throw new Error('The NOAA GFS forecast is incomplete.')
    grids.native = { key, slices: result.slices, run: nativeRun(request, result.slices) }
  }
  const base = grids.native
  if (!field || base.run.availableFields.includes(field)) return base.run

  // Add one field atomically. A failed or cancelled load leaves the wind,
  // pressure and previously successful fields usable for the same request.
  const spans = base.slices.map(({ ranges }) => {
    const span = ranges[field]
    if (!span) throw new Error('NOAA did not publish ' + field + ' at this level.')
    return span
  })
  const result = await readWorker({ ...request, field, spans }, signal)
  signal?.throwIfAborted()
  if (!('values' in result) || result.values.length !== GFS_STEPS) throw new Error('The NOAA GFS field is incomplete.')
  const slices = base.slices.map((slice, index) => {
    const values = result.values[index]
    if (values.length !== slice.u.length) throw new Error('The NOAA GFS field is incomplete.')
    // The pressure-level winds already carry the per-time surface pressure mask.
    if (level !== 'surface') {
      for (let i = 0; i < values.length; i++) if (!Number.isFinite(slice.u[i])) values[i] = NaN
    }
    return { ...slice, [field]: values }
  })
  const run = nativeRun(request, slices)
  grids.native = { key, slices, run }
  return run
}
