import { withBase } from '@/lib/dataUrl'
import { fetchJson } from '@/lib/fetchJson'
import { forecastGrids } from './cache'
import { parseLive } from './live'
import { pressureAnomalies } from './pressureNormal'
import { forecastRequest, VISIBLE_HISTORY } from './request'
import { buildRun, type ForecastSlice } from './run'
import { loadTransport } from './transport'
import { BC_REPLAY_BOUNDS, BC_REPLAY_TIME, GFS_SOURCE, REPLAY_BOUNDS, WIND_LEVELS, type ForecastRun } from './types'

const ARCHIVE = '/weather-studio/gfs-pacific-20241119.bin.gz'
const NORMAL = '/weather-studio/era5-pacific-1990-2019.json.gz'
const START = Date.UTC(2024, 10, 19)
const GRID = { ...REPLAY_BOUNDS, width: 121, height: 69 }
const STEPS = 24
const STEP_HOURS = 3
const HEADER = 'GFS2411\n'

/** See scripts/weather-studio/forecast-replay.py for source GRIB messages and packing. */
export function decodeReplay(buffer: ArrayBuffer, crop?: unknown, transport?: readonly Float32Array[]): ForecastRun {
  const cells = GRID.width * GRID.height
  const length = STEPS * (12 + 2 * WIND_LEVELS.length) * cells
  if (
    buffer.byteLength !== HEADER.length + 2 * length ||
    new TextDecoder().decode(buffer.slice(0, HEADER.length)) !== HEADER
  ) {
    throw new Error('The Pacific cyclone archive is incomplete or invalid.')
  }

  // Little-endian signed 16-bit samples: low bytes first, then signed high bytes.
  const low = new Uint8Array(buffer, HEADER.length, length)
  const high = new Int8Array(buffer, HEADER.length + length, length)
  let cursor = 0
  function read(scale = 10) {
    const values = new Float32Array(cells)
    for (let i = 0; i < cells; i++, cursor++) {
      const sample = low[cursor] + 256 * high[cursor]
      values[i] = sample === -32768 ? NaN : sample / scale
    }
    return values
  }

  const departure = pressureAnomalies(crop, GRID, START)
  // All columns share the replay's valid times, independent of the selected
  // wind level and rain window. A short archive could shift every later hour.
  const ivt = transport?.length === STEPS && transport.every((plane) => plane.length === cells) ? transport : null
  const missing = new Float32Array(cells).fill(NaN)
  const slices = Array.from({ length: STEPS }, (_, i): ForecastSlice => {
    const time = START + (i + 1) * STEP_HOURS * 3_600_000
    const temperature = read()
    const apparent = read()
    const humidity = read()
    const pressure = read()
    const pressureAnomaly = departure(time, pressure)
    const cloud = read()
    const gust = read()
    const precipitation = read(16)
    // Estimated split of total liquid equivalent, using a 10:1 snow ratio (mm → cm).
    const snow = read(16)
    const rain = precipitation.map((value, j) => value - snow[j])
    const cape = read(1)
    const cloudLayers = { low: read(), mid: read(), high: read() }
    const winds = {} as ForecastSlice['winds']
    for (const level of WIND_LEVELS) winds[level] = { u: read(), v: read() }
    return {
      time,
      fields: {
        temperature,
        apparent,
        humidity,
        pressure,
        pressureAnomaly,
        ivt: ivt?.[i] ?? missing,
        cloud,
        gust,
        precipitation,
        rain,
        snow,
        cape,
      },
      winds,
      cloudLayers,
    }
  })
  return buildRun(
    {
      model: 'replay',
      grid: GRID,
      stepHours: STEP_HOURS,
      attribution: 'NOAA / NCEP GFS · 19 Nov 2024 00 UTC',
      sourceUrl: GFS_SOURCE,
    },
    slices,
  )
}

async function loadGfsArchive(signal?: AbortSignal) {
  const response = await fetch(withBase(ARCHIVE), { signal })
  if (!response.ok) throw new Error(`The Pacific cyclone archive could not be loaded (HTTP ${response.status}).`)
  const archive = await response.arrayBuffer()
  const bytes = new Uint8Array(archive)
  // A static host may already have applied Content-Encoding: gzip.
  if (bytes[0] !== 31 || bytes[1] !== 139) return archive
  if (typeof DecompressionStream === 'undefined') throw new Error('The replay needs a browser with gzip support.')
  const stream = new Blob([archive]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Response(stream).arrayBuffer()
}

export async function loadReplay(signal?: AbortSignal): Promise<ForecastRun> {
  // A failed optional archive disables just that field. Neither has a live
  // fallback or an approximation from the remaining surface fields.
  const [data, crop, transport] = await Promise.all([
    loadGfsArchive(signal),
    fetchJson(NORMAL, signal).catch(() => undefined),
    loadTransport(signal).catch(() => undefined),
  ])
  signal?.throwIfAborted()
  return decodeReplay(data, crop, transport)
}

/** Captured Open-Meteo response, kept separate from the live cache and never a fallback. */
export async function loadBcReplay(signal?: AbortSignal): Promise<ForecastRun> {
  const grids = forecastGrids()
  await Promise.resolve()
  signal?.throwIfAborted()
  if (grids.bcReplay) return grids.bcReplay
  const archive = await fetchJson<{ model: string; data: unknown }>('/weather-studio/gem-bc-20261229.json.gz', signal)
  signal?.throwIfAborted()
  const run = parseLive(archive.data, forecastRequest('gem_seamless', BC_REPLAY_BOUNDS))
  if (archive.model !== run.model || run.times[VISIBLE_HISTORY] !== BC_REPLAY_TIME) {
    throw new Error('The BC forecast archive does not match the selected replay.')
  }
  grids.bcReplay = { ...run, attribution: 'ECCC GEM via Open-Meteo · CC BY 4.0 · 29 Dec 2026 19 UTC replay' }
  return grids.bcReplay
}
