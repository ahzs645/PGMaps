import { stat } from 'node:fs/promises'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'
import { BC_DATA_MAPPER_ORIGIN } from '../../../../src/lib/desktop/contract.ts'
import { fileResponse } from './fileResponse.ts'

type Shape =
  | { kind: 'geojson'; count: number; fields: string[]; geometry?: string }
  | { kind: 'array'; count: number }
  | { kind: 'object'; fields: string[] }
  | { kind: 'csv'; header: string }
type Entry = { name: string; hosted: boolean; live: boolean; shape?: Shape }
export type BcCatalogue = { files: Entry[]; baseUrl: string; appUrl: string }
type Options = {
  catalogue: BcCatalogue
  local: string
  bundled: string
  online(): boolean
  live(name: string, signal: AbortSignal): Promise<Uint8Array>
  published(url: string, signal: AbortSignal): Promise<Uint8Array>
}

type Read = { data: Uint8Array; expires: number }
type Flight = { controller: AbortController; result: Promise<Read>; users: number }
const CACHE_BYTES = 64 * 1024 * 1024
const FRESH_MS = 5 * 60_000
const RETRY_MS = 30_000
const MAX_ACTIVE = 4

/** Use the same 20% loss guard as the scraper. A seasonal CSV can restart with one observation. */
function checked(file: Entry, bytes: Uint8Array) {
  const shape = file.shape
  if (!shape || !bytes.length || bytes.byteLength > CACHE_BYTES) throw Error('Unexpected file size')
  const raw = file.name.endsWith('.gz') ? gunzipSync(bytes, { maxOutputLength: 96 * 1024 * 1024 }) : bytes
  const text = new TextDecoder('utf-8', { fatal: true }).decode(raw).trim()
  if (shape.kind === 'csv') {
    if (!text.includes('\n') || text.split(/\r?\n/, 1)[0] !== shape.header) throw Error('CSV changed')
    return
  }
  const value = JSON.parse(text)
  if (!value || value.error) throw Error('Invalid data')
  if (shape.kind === 'object') {
    if (typeof value !== 'object' || Array.isArray(value) || !shape.fields.every((key) => Object.hasOwn(value, key)))
      throw Error('JSON fields changed')
    return
  }
  const rows = shape.kind === 'array' ? value : value.features
  if (!Array.isArray(rows) || rows.length < shape.count * 0.8) throw Error('Missing rows')
  if (shape.kind === 'geojson') {
    if (value.type !== 'FeatureCollection' || rows.some((row) => row?.type !== 'Feature'))
      throw Error('Invalid features')
    const first = rows.find((row) => row.geometry?.type)
    if (
      shape.geometry &&
      (!first ||
        first.geometry.type.replace(/^Multi/, '') !== shape.geometry ||
        !shape.fields.every((key) => Object.hasOwn(first.properties ?? {}, key)))
    )
      throw Error('Layer schema changed')
  }
}

function mime(name: string) {
  const types: Record<string, string> = {
    '.json': 'application/json',
    '.geojson': 'application/geo+json',
    '.gz': 'application/gzip',
    '.csv': 'text/csv',
    '.tif': 'image/tiff',
    '.jpg': 'image/jpeg',
  }
  return types[path.extname(name)] ?? 'application/octet-stream'
}

/** Bounded parallelism for pages like Parks that open many datasets together. */
function slots() {
  let active = 0
  const waiting = new Set<() => void>()
  return async (signal: AbortSignal, work: () => Promise<Read>) => {
    signal.throwIfAborted()
    if (active >= MAX_ACTIVE) {
      await new Promise<void>((resolve, reject) => {
        const cancel = () => {
          waiting.delete(start)
          reject(signal.reason)
        }
        const start = () => {
          signal.removeEventListener('abort', cancel)
          resolve()
        }
        waiting.add(start)
        signal.addEventListener('abort', cancel, { once: true })
      })
    }
    active++
    try {
      signal.throwIfAborted()
      return await work()
    } finally {
      active--
      const next = waiting.values().next().value
      if (next) {
        waiting.delete(next)
        next()
      }
    }
  }
}

export function createBcDataFiles(options: Options) {
  const { catalogue } = options
  const index = new Map(catalogue.files.map((file) => [BC_DATA_MAPPER_ORIGIN + '/data/' + file.name, file]))
  const recent = new Map<string, string>()
  const cache = new Map<string, Read>()
  const failed = new Map<string, number>()
  const pending = new Map<string, Flight>()
  const schedule = slots()
  let preferCurrent = true
  let size = 0
  function record(name: string, source: string) {
    recent.delete(name)
    recent.set(name, source)
    if (recent.size > 20) recent.delete(recent.keys().next().value!)
  }
  async function update(file: Entry, signal: AbortSignal): Promise<Read> {
    const { name, hosted, live } = file
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(live ? 20_000 : 8_000)])
    const data = live
      ? await options.live(name, deadline)
      : await options.published((hosted ? catalogue.baseUrl : catalogue.appUrl) + '/' + name, deadline)
    deadline.throwIfAborted()
    checked(file, data)
    const read = { data, expires: Date.now() + FRESH_MS }
    while (size + data.byteLength > CACHE_BYTES) {
      const oldest = cache.keys().next().value!
      size -= cache.get(oldest)!.data.byteLength
      cache.delete(oldest)
    }
    cache.set(name, read)
    size += data.byteLength
    failed.delete(name)
    return read
  }
  async function current(file: Entry, signal: AbortSignal) {
    const { name } = file
    const previous = cache.get(name)
    if (previous) {
      if (previous.expires > Date.now()) return previous
      size -= previous.data.byteLength
      cache.delete(name)
    }
    if ((failed.get(name) ?? 0) > Date.now()) throw Error('Retry later')
    let flight = pending.get(name)
    if (!flight) {
      const controller = new AbortController()
      const result = schedule(controller.signal, () => update(file, controller.signal)).finally(() => {
        if (pending.get(name)?.controller === controller) pending.delete(name)
      })
      flight = { controller, result, users: 0 }
      pending.set(name, flight)
    }
    const job = flight
    job.users++
    // An abandoned map must not stop the same file loading for a second map.
    return new Promise<Read>((resolve, reject) => {
      const abort = () => reject(signal.reason)
      signal.addEventListener('abort', abort, { once: true })
      job.result.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
    }).finally(() => {
      if (--job.users === 0 && pending.get(name) === job) {
        pending.delete(name)
        job.controller.abort()
      }
    })
  }
  async function handle(request: Request, headers: Headers) {
    const file = index.get(request.url)
    if (!file) return new Response(null, { status: 404, headers })
    const { name, hosted, live, shape } = file
    const signal = request.signal
    signal.throwIfAborted()
    headers.set('Content-Type', mime(name))
    headers.set('Access-Control-Expose-Headers', 'X-PGMaps-Source, Content-Length, Content-Range, Accept-Ranges')
    function mark(source: string) {
      headers.set('X-PGMaps-Source', source)
      record(name, source)
    }
    // A range must always describe the very same file, even when connectivity changes.
    const refresh = preferCurrent && shape && !request.headers.has('range') && options.online()
    if (refresh) {
      try {
        const { data } = await current(file, signal)
        signal.throwIfAborted()
        mark(live ? 'live' : 'published')
        return new Response(new Uint8Array(data), { headers })
      } catch {
        signal.throwIfAborted()
        if (!failed.has(name) || failed.get(name)! <= Date.now()) failed.set(name, Date.now() + RETRY_MS)
      }
    }
    const saved = path.join(hosted ? options.bundled : options.local, name)
    try {
      const info = await stat(saved)
      signal.throwIfAborted()
      mark(refresh ? 'fallback' : 'saved')
      return fileResponse(request, saved, info, headers)
    } catch {
      signal.throwIfAborted()
      mark('unavailable')
      return new Response(null, { status: 503, headers })
    }
  }
  return {
    handle,
    record,
    get enabled() {
      return preferCurrent
    },
    setEnabled(value: boolean) {
      preferCurrent = value
      failed.clear()
      cache.clear()
      size = 0
      for (const job of pending.values()) job.controller.abort()
      pending.clear()
    },
    report: () =>
      [...recent]
        .reverse()
        .map(([name, source]) => source + ' · ' + name)
        .join('\n'),
  }
}
