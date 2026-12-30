import { decodeGfs, type GfsStep } from './grib'
import { GFS_INTERVAL, GFS_STEPS, type NativeRequest, type NativeSlice, type NativeSpan } from './nativeGrid'
import type { NativeField } from './types'

export const INDEX_LIMIT = 64 * 1024
export const LOAD_LIMIT = 14 * 1024 * 1024
const FIELD_LIMIT = 4 * 1024 * 1024
const SOURCE = 'https://noaa-gfs-bdp-pds.s3.amazonaws.com/'
const INDEX_ERROR = 'NOAA did not publish the expected wind and pressure records for this run.'

interface RecordSet {
  step: GfsStep
  url: string
  pressure: NativeSpan
  wind: NativeSpan
  surface?: NativeSpan
  ranges: NativeSlice['ranges']
}

/** Separate GRIB messages are byte-indexed by NOAA. Match the cycle and lead
 * for every requested message, including the second of an adjacent pair. */
export function indexLookup(index: string, stamp: string, lead: number) {
  const rows = index
    .trim()
    .split('\n')
    .map((line) => line.split(':'))
  const find = (name: string) =>
    rows.findIndex((r) => r[2] === 'd=' + stamp && r[3] + ':' + r[4] === name && r[5] === lead + ' hour fcst')
  return (name: string, pair?: string): NativeSpan | undefined => {
    const i = find(name)
    if (i < 0 || (pair && find(pair) !== i + 1)) return undefined
    const start = Number(rows[i]?.[1])
    const length = Number(rows[i + (pair ? 2 : 1)]?.[1]) - start
    const split = pair ? Number(rows[i + 1]?.[1]) - start : undefined
    if (
      !(Number.isSafeInteger(start) && start >= 0 && Number.isSafeInteger(length) && length > 0 && length <= LOAD_LIMIT)
    )
      return undefined
    if (pair && !(split && Number.isSafeInteger(split) && split > 0 && split < length)) return undefined
    return { start, length, split }
  }
}

function records(step: GfsStep, url: string, stamp: string, index: string): RecordSet {
  const span = indexLookup(index, stamp, step.lead)
  const level = step.level === 'surface' ? '10 m above ground' : step.level + ' mb'
  const pressure = span('PRMSL:mean sea level')
  const wind = span('UGRD:' + level, 'VGRD:' + level)
  const surface = step.level === 'surface' ? undefined : span('PRES:surface')
  if (!pressure || !wind || (step.level !== 'surface' && !surface)) throw new Error(INDEX_ERROR)
  // Keep just the offsets for optional fields. Their absence cannot invalidate wind or pressure.
  const height = step.level === 'surface' ? '2 m above ground' : level
  return {
    step,
    url,
    pressure,
    wind,
    surface,
    ranges: { temperature: span('TMP:' + height), humidity: span('RH:' + height) },
  }
}

// A complete object can exceed 150 MB. Never consume it when a server ignores Range.
export async function getBytes(url: string, signal: AbortSignal, span?: NativeSpan) {
  const headers = span ? { Range: 'bytes=' + span.start + '-' + (span.start + span.length - 1) } : undefined
  const response = await fetch(url, { headers, signal })
  const size = Number(response.headers.get('content-length'))
  if (!response.ok) throw new Error('NOAA GFS is unavailable (HTTP ' + response.status + '). Try again later.')
  if (span ? response.status !== 206 || size !== span.length : !(size > 0 && size <= INDEX_LIMIT)) {
    await response.body?.cancel()
    throw new Error('NOAA GFS did not return the requested byte range.')
  }
  const data = await response.arrayBuffer()
  if (data.byteLength !== size) throw new Error('The NOAA GFS download was interrupted.')
  return data
}

export async function parallel<T, R>(items: T[], read: (item: T) => Promise<R>) {
  const results = new Array<R>(items.length)
  let next = 0
  async function consume() {
    while (next < items.length) {
      const i = next++
      results[i] = await read(items[i])
    }
  }
  await Promise.all(Array.from({ length: 4 }, consume))
  return results
}

export function gfsAddress(issued: number, lead: number) {
  const stamp = new Date(issued).toISOString().replace(/\D/g, '').slice(0, 10)
  const cycle = stamp.slice(8)
  const prefix = SOURCE + 'gfs.' + stamp.slice(0, 8) + '/' + cycle + '/atmos/gfs.t' + cycle + 'z.pgrb2.0p50.f'
  return { stamp, url: prefix + String(lead).padStart(3, '0') }
}

function steps({ issued, grid, firstLead, level }: NativeRequest) {
  return Array.from({ length: GFS_STEPS }, (_, i) => {
    const lead = firstLead + i * GFS_INTERVAL
    return { step: { issued, grid, level, lead }, ...gfsAddress(issued, lead) }
  })
}

/** Ten small indexes, ten wind pairs, ten MSL pressure messages and at most
 * ten surface pressure messages. Check the full budget before requesting data. */
export async function fetchNative(request: NativeRequest): Promise<NativeSlice[]> {
  const { level } = request
  const controller = new AbortController()
  const { signal } = controller
  try {
    const indexes = await parallel(steps(request), async ({ step, stamp, url }) => {
      const index = await getBytes(url + '.idx', signal)
      return records(step, url, stamp, new TextDecoder().decode(index))
    })
    const bytes = indexes.reduce(
      (sum, i) => sum + INDEX_LIMIT + i.pressure.length + i.wind.length + (i.surface?.length ?? 0),
      0,
    )
    if (bytes > LOAD_LIMIT) throw new Error('This GFS selection exceeds the 14 MiB transfer limit.')

    const data = indexes.map(({ ranges }) => ({ ranges }) as NativeSlice & { surface?: Float32Array })
    const jobs = indexes.flatMap(({ url, step, pressure, wind, surface }, i) => {
      const arrays = data[i]
      return [
        async () => {
          const raw = await getBytes(url, signal, pressure)
          arrays.pressure = decodeGfs(new DataView(raw), 'pressure', step)
        },
        async () => {
          const raw = await getBytes(url, signal, wind)
          arrays.u = decodeGfs(new DataView(raw, 0, wind.split), 'u', step)
          arrays.v = decodeGfs(new DataView(raw, wind.split), 'v', step)
        },
        ...(surface
          ? [
              async () => {
                const raw = await getBytes(url, signal, surface)
                arrays.surface = decodeGfs(new DataView(raw), 'surfacePressure', step)
              },
            ]
          : []),
      ]
    })
    await parallel(jobs, (job) => job())
    return data.map(({ u, v, pressure, surface, ranges }) => {
      for (let i = 0; i < pressure.length; i++) {
        pressure[i] /= 100 // Pa to hPa
        if (level !== 'surface' && !(surface && surface[i] >= 100 * level)) u[i] = v[i] = NaN
      }
      return { u, v, pressure, ranges }
    })
  } finally {
    controller.abort()
  }
}

/** One range per time, using offsets retained by the base wind request. */
export async function fetchNativeField(request: NativeRequest, field: NativeField, spans: NativeSpan[]) {
  if (spans.length !== GFS_STEPS || spans.reduce((sum, span) => sum + span.length, 0) > FIELD_LIMIT)
    throw new Error('This GFS field exceeds the 4 MiB transfer limit.')
  const controller = new AbortController()
  try {
    return await parallel(
      steps(request).map((data, index) => ({ ...data, span: spans[index] })),
      async ({ url, step, span }) => {
        const raw = await getBytes(url, controller.signal, span)
        const values = decodeGfs(new DataView(raw), field, step)
        if (field === 'temperature') for (let i = 0; i < values.length; i++) values[i] -= 273.15
        return values
      },
    )
  } finally {
    controller.abort()
  }
}
