import { HOUR } from '../time'

// ECCC HRDPS continental GRIB2 mirror. Source Cooperative's S3 upload time can lag
// the run by ~10 h. Keep valid UTC times fixed while trying older complete cycles.
const BASE = 'https://s3-us-west-2.amazonaws.com/us-west-2.opendata.source.coop/dynamical/eccc-hrdps-grib/'
const RUN = 6 * HOUR
const STEP = 3 * HOUR
const FIELDS = ['UGRD', 'VGRD', 'PRMSL'] as const
export type HrdpsField = (typeof FIELDS)[number]
const MAX_FILE = 3 * 1024 * 1024
const MAX_RUN = 18 * 1024 * 1024
const SIZE_ERROR = 'Unexpected HRDPS file size.'
const SOURCE_ERROR = 'HRDPS changed during retrieval. Reload the forecast.'

export function hrdpsUrl(issued: number, leadHours: number, field: HrdpsField) {
  if (!Number.isSafeInteger(issued) || issued < Date.UTC(2000, 0) || issued > Date.UTC(9999, 11, 31) || issued % RUN)
    throw Error('Invalid HRDPS cycle.')
  if (!Number.isInteger(leadHours) || leadHours < 0 || leadHours > 48 || !FIELDS.includes(field))
    throw Error('Invalid HRDPS field or lead.')
  const iso = new Date(issued).toISOString()
  const day = iso.slice(0, 10).replace(/-/g, '')
  const hh = iso.slice(11, 13)
  const lead = String(leadHours).padStart(3, '0')
  const name = field === 'PRMSL' ? 'PRMSL_MSL' : field + '_AGL-10m'
  const file = `${day}T${hh}Z_MSC_HRDPS_${name}_RLatLon0.0225_PT${lead}H.grib2`
  return `${BASE}${day}/${hh}/${lead}/${file}`
}

interface FileInfo {
  bytes: number
  etag: string | null
  modified: number
}
export interface HrdpsFrame {
  issued: number
  leadHours: number
  time: number
  files: Record<HrdpsField, FileInfo>
}

function metadata(response: Response): FileInfo {
  if (response.status !== 200) throw Error('HRDPS returned HTTP ' + response.status + '.')
  const bytes = Number(response.headers.get('Content-Length'))
  if (!Number.isSafeInteger(bytes) || bytes < 20 || bytes > MAX_FILE) throw Error(SIZE_ERROR)
  const etag = response.headers.get('ETag')
  const modified = Date.parse(response.headers.get('Last-Modified') ?? '')
  if (!Number.isFinite(modified)) throw Error('Missing HRDPS source metadata.')
  return { bytes, etag, modified }
}

// One deadline covers all retries. Abort outstanding sibling requests on error or cancellation.
async function bounded<T>(parent: AbortSignal, timeout: number, task: (signal: AbortSignal) => Promise<T>) {
  const controller = new AbortController()
  const abort = () => controller.abort()
  parent.throwIfAborted()
  parent.addEventListener('abort', abort, { once: true })
  const timer = setTimeout(abort, timeout)
  try {
    return await task(controller.signal)
  } catch (error) {
    parent.throwIfAborted()
    if (controller.signal.aborted) throw Error('HRDPS mirror timed out.')
    if (error instanceof TypeError) throw Error('Could not reach the HRDPS mirror. Try again later.')
    throw error
  } finally {
    clearTimeout(timer)
    parent.removeEventListener('abort', abort)
    abort()
  }
}

const OPTIONS: RequestInit = { mode: 'cors', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' }

// Probe the last pressure file first. A missing object rejects the whole run. Avoid
// custom headers. An If-Match request would require a CORS preflight.
async function inspect(issued: number, firstLead: number, signal: AbortSignal, request: typeof fetch) {
  const head = async (leadHours: number, field: HrdpsField) => {
    const response = await request(hrdpsUrl(issued, leadHours, field), {
      ...OPTIONS,
      signal,
      method: 'HEAD',
      cache: 'no-store',
    })
    return response.status === 404 ? null : metadata(response)
  }
  const last = await head(firstLead + 6, 'PRMSL')
  if (!last) return null
  const frames: HrdpsFrame[] = []
  let bytes = 0
  let published = 0
  for (const leadHours of [firstLead, firstLead + 3, firstLead + 6]) {
    const [UGRD, VGRD, PRMSL] = await Promise.all([
      head(leadHours, 'UGRD'),
      head(leadHours, 'VGRD'),
      leadHours === firstLead + 6 ? last : head(leadHours, 'PRMSL'),
    ])
    if (!UGRD || !VGRD || !PRMSL) return null
    bytes += UGRD.bytes + VGRD.bytes + PRMSL.bytes
    if (bytes > MAX_RUN) throw Error('HRDPS exceeds the six-hour download limit.')
    published = Math.max(published, UGRD.modified, VGRD.modified, PRMSL.modified)
    frames.push({ issued, leadHours, time: issued + leadHours * HOUR, files: { UGRD, VGRD, PRMSL } })
  }
  return { issued, times: frames.map((f) => f.time), frames, bytes, published }
}

/** Metadata only. Distinguish publication of the last mirror object from model initialization. */
export function resolveHrdps(signal: AbortSignal, now = Date.now(), request = fetch) {
  return bounded(signal, 20_000, async (inner) => {
    const start = Math.floor(now / STEP) * STEP
    const latest = Math.floor(now / RUN) * RUN
    for (let i = 0; i < 4; i++) {
      const issued = latest - i * RUN
      const run = await inspect(issued, (start - issued) / HOUR, inner, request)
      if (run) return run
    }
    throw Error('No complete HRDPS cycle in the last 24 hours.')
  })
}

async function readFile(frame: HrdpsFrame, field: HrdpsField, signal: AbortSignal, request: typeof fetch) {
  const url = hrdpsUrl(frame.issued, frame.leadHours, field)
  const response = await request(url, { ...OPTIONS, signal })
  const { bytes, etag, modified } = metadata(response)
  const info = frame.files[field]
  // ETag is exposed by Source Cooperative. Last-Modified is also CORS safelisted.
  const changed = info.etag && etag ? info.etag !== etag : info.modified !== modified
  if (bytes !== info.bytes || changed) throw Error(SOURCE_ERROR)
  if (!response.body) throw Error('Missing HRDPS data stream.')
  const reader = response.body.getReader()
  const data = new Uint8Array(bytes)
  let offset = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (offset + value.length > bytes) throw Error(SIZE_ERROR)
      data.set(value, offset)
      offset += value.length
    }
  } finally {
    void reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
  // Each object must contain exactly one GRIB2 message. The decoder separately
  // checks the parameter, level, cycle, lead, packing and grid before use.
  const view = new DataView(data.buffer)
  if (
    offset !== bytes ||
    view.getUint32(0) !== 0x47524942 ||
    data[7] !== 2 ||
    view.getUint32(8) !== 0 ||
    view.getUint32(12) !== bytes ||
    view.getUint32(bytes - 4) !== 0x37373737
  )
    throw Error('Incomplete or invalid HRDPS GRIB2 response.')
  return data.buffer
}

/** Fetch one complete step. Decode and project these three arrays before requesting the next. */
export function fetchHrdpsFrame(frame: HrdpsFrame, signal: AbortSignal, request = fetch) {
  return bounded(signal, 25_000, async (inner) => {
    if (frame.time !== frame.issued + frame.leadHours * HOUR) throw Error('Invalid HRDPS valid time.')
    const [UGRD, VGRD, PRMSL] = await Promise.all(FIELDS.map((field) => readFile(frame, field, inner, request)))
    return { UGRD, VGRD, PRMSL }
  })
}
