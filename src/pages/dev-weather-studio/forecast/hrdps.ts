import { closest, HOUR } from '../time'
import { forecastGrids } from './cache'
import { hrdpsIndex } from './hrdpsProjection'
import { nativeSlices } from './native'
import { liveGrid } from './request'
import { buildRun } from './run'
import type { ForecastBounds, ForecastGrid, ForecastRun } from './types'

const STEP = 3 * HOUR
const EDGE_ERROR = 'HRDPS does not cover enough of this view. Centre on southern Canada or choose a global model.'

export interface HrdpsJob {
  grid: ForecastGrid
  now: number
}

interface HrdpsResult {
  issued: number
  times: number[]
  slices: { u: Float32Array; v: Float32Array; pressure: Float32Array }[]
}

export type HrdpsReply = HrdpsResult | { error: string }

/** Approximate the native 2.5 km pitch at the view's central latitude. Very
 * wide views sample more coarsely, and still respect the curved domain edges. */
export function hrdpsGrid(bounds: ForecastBounds): ForecastGrid {
  const area = liveGrid(bounds)
  // Rounded out from the rotated grid's geographic extrema. This keeps a
  // world-scale view from spending most of its sample budget over ocean.
  const left = Math.max(-153, area.west)
  const right = Math.min(-40, area.east)
  const bottom = Math.max(27, area.south)
  const top = Math.min(71, area.north)
  if (!(left < right && bottom < top)) throw new Error(EDGE_ERROR)
  const dy = 0.0225
  const dx = dy / Math.cos(((bottom + top) * Math.PI) / 360)
  const west = Math.floor(left / dx) * dx
  const east = Math.ceil(right / dx) * dx
  const south = Math.floor(bottom / dy) * dy
  const north = Math.ceil(top / dy) * dy
  const width = Math.min(400, 1 + Math.round((east - west) / dx))
  const height = Math.min(300, 1 + Math.round((north - south) / dy))
  const grid = { west, east, south, north, width, height }

  // Require at least one complete bilinear sample cell before downloading.
  const inside = (x: number, y: number) =>
    hrdpsIndex(west + (x * (east - west)) / (width - 1), north - (y * (north - south)) / (height - 1))
  for (let y = 1; y < height; y++) {
    for (let x = 1; x < width; x++) {
      if (inside(x, y) && inside(x - 1, y) && inside(x, y - 1) && inside(x - 1, y - 1)) return grid
    }
  }
  throw new Error(EDGE_ERROR)
}

function hrdpsRun(grid: ForecastGrid, { issued, times, slices }: HrdpsResult, now: number): ForecastRun {
  const start = Math.floor(now / STEP) * STEP
  if (
    !Number.isSafeInteger(issued) ||
    issued % (6 * HOUR) ||
    issued > start ||
    now - issued >= 24 * HOUR ||
    times.length !== 3 ||
    times.some((time, i) => time !== start + i * STEP)
  ) {
    throw new Error('This HRDPS forecast no longer matches the current time. Reload the forecast.')
  }
  const size = grid.width * grid.height
  if (
    slices.length !== times.length ||
    slices.some(({ u, v, pressure }) =>
      [u, v, pressure].some((values) => values.length !== size || !values.some(Number.isFinite)),
    )
  )
    throw new Error('The HRDPS forecast is incomplete for this area.')
  const stamp = new Date(issued).toISOString().slice(0, 13).replace('T', ' ')
  const { west, east, south, north, width, height } = grid
  const dx = (111.2 * (east - west) * Math.cos(((north + south) * Math.PI) / 360)) / (width - 1)
  const dy = (111.2 * (north - south)) / (height - 1)
  const spacing = `${width}×${height} samples, ~${dx.toFixed(1)}×${dy.toFixed(1)} km at centre`
  return buildRun(
    {
      model: 'hrdps_native',
      grid,
      currentIndex: closest(times, now),
      stepHours: 3,
      availableFields: ['wind', 'pressure'],
      availableLevels: ['surface'],
      attribution: `ECCC HRDPS 2.5 km via Dynamical · ${stamp} UTC run · ${spacing}`,
      sourceUrl: 'https://source.coop/dynamical/eccc-hrdps-grib',
    },
    nativeSlices(grid, 'surface', times, slices),
  )
}

async function readWorker(job: HrdpsJob, signal?: AbortSignal) {
  const worker = new Worker(new URL('./hrdps.worker.ts', import.meta.url), { type: 'module' })
  let abort: () => void
  let timeout: ReturnType<typeof setTimeout>
  const result = new Promise<HrdpsResult>((resolve, reject) => {
    abort = () => reject(signal?.reason)
    signal?.addEventListener('abort', abort, { once: true })
    timeout = setTimeout(() => reject(new Error('The HRDPS forecast took too long to load. Try again later.')), 120_000)
    worker.onerror = () => reject(new Error('Could not open the ECCC HRDPS reader.'))
    worker.onmessage = ({ data }: MessageEvent<HrdpsReply>) => {
      if ('error' in data) reject(new Error(data.error))
      else resolve(data)
    }
    worker.postMessage(job)
  })
  try {
    return await result
  } finally {
    worker.terminate()
    clearTimeout(timeout!)
    signal?.removeEventListener('abort', abort!)
  }
}

export async function loadHrdps(bounds: ForecastBounds, signal?: AbortSignal, force = false): Promise<ForecastRun> {
  signal?.throwIfAborted()
  const grids = forecastGrids()
  const cached = grids.hrdps
  const grid = hrdpsGrid(bounds)
  const now = Date.now()
  const key = JSON.stringify([grid, Math.floor(now / HOUR)])
  if (!force && cached?.key === key && cached.expires > now) {
    // The nearest frame can change at half past the hour within a cache window.
    const { run } = cached
    const currentIndex = closest(run.times, now)
    return run.currentIndex === currentIndex ? run : { ...run, currentIndex }
  }
  grids.hrdps = undefined
  const result = await readWorker({ grid, now }, signal)
  signal?.throwIfAborted()
  const run = hrdpsRun(grid, result, Date.now())
  grids.hrdps = { key, expires: now + 600_000, run }
  return run
}
