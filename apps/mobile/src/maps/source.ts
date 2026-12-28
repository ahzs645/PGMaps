import { Gunzip, strFromU8 } from 'fflate'
import { nativeMapData } from '../../modules/map-data'
import { contentRevision, revisionSources } from '@/lib/mapApps/sourceRevisions'
import { publicPath, sourceVersion, type Version } from '../offline/versions'
import config from '@/config/data-hosts.json'
import { parseDataHosts } from '@/lib/dataHosts'
import { resolveDataPath } from '@/lib/resolveDataPath'
import { SITE } from '@/lib/mapApps/links'

const hosts = parseDataHosts(config)
export const site = (process.env.EXPO_PUBLIC_PGMAPS_SITE || SITE).replace(/\/+$/, '')

export function withBase(path: string) {
  return resolveDataPath(path, site, hosts)
}

// A microtask would keep the JS thread until the entire response is ready.
// Give native gestures and a newer map's AbortController a turn between batches.
export async function yieldToNavigation(signal: AbortSignal) {
  await new Promise<void>((resume) => setTimeout(resume, 0))
  if (signal.aborted) throw Error('Cancelled')
}

// Hosts may return .gz objects with the content encoding already removed.
// Stream binary consumers through the same cancellable reader as JSON.
export async function decodeChunks(bytes: Uint8Array, signal: AbortSignal, consume: (chunk: Uint8Array) => void) {
  if (signal.aborted) throw Error('Cancelled')
  // Also bound the work done between yields when the server has inflated
  // a large response (e.g. a province-wide polygon layer) for us.
  const stream = bytes[0] === 31 && bytes[1] === 139 ? new Gunzip(consume) : undefined
  const step = stream ? 16 * 1024 : 64 * 1024
  let start = performance.now()
  for (let i = 0; i < bytes.length; i += step) {
    const chunk = bytes.subarray(i, i + step)
    if (stream) stream.push(chunk, i + step >= bytes.length)
    else consume(chunk)
    if (performance.now() - start >= 14) {
      await yieldToNavigation(signal)
      start = performance.now()
    }
  }
}

export async function inflate(bytes: Uint8Array, signal: AbortSignal) {
  if (signal.aborted) throw Error('Cancelled')
  if (bytes[0] !== 31 || bytes[1] !== 139) return bytes
  if (nativeMapData) {
    const result = await nativeMapData.gunzip(bytes, 0, 0, [])
    if (signal.aborted) throw Error('Cancelled')
    return result
  }
  const chunks: Uint8Array[] = []
  let size = 0
  await decodeChunks(bytes, signal, (chunk) => {
    chunks.push(chunk)
    size += chunk.length
  })
  // Decode once so UTF-8 characters split across chunks stay intact.
  const result = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    result.set(chunk, offset)
    offset += chunk.length
  }
  return result
}

export function reader(signal: AbortSignal, versions?: Version[]) {
  const request = async (path: string) => {
    const response = await fetch(withBase(path), { signal })
    let version: Version | undefined
    if (response.ok && versions && publicPath(path) && versions.length < 32) {
      version = sourceVersion(path, response.headers)
      versions.push(version)
    }
    return { response, version }
  }
  // The restaurant reader handles missing optional sources itself.
  const raw = async (path: string) => {
    const { response, version } = await request(path)
    if (!version || !revisionSources.includes(path)) return response
    return {
      ok: response.ok,
      status: response.status,
      async json() {
        const text = await response.text()
        if (signal.aborted) throw Error('Cancelled')
        version.revision = contentRevision(text)
        return JSON.parse(text)
      },
    }
  }
  const get = async (path: string) => {
    const { response } = await request(path)
    if (!response.ok) throw Error('Data request failed (' + response.status + ').')
    return response
  }
  const json = async <T>(path: string): Promise<T> => {
    const response = await get(path)
    if (!path.endsWith('.gz')) return response.json()
    // A host may have already removed a gzip content encoding.
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (signal.aborted) throw Error('Cancelled')
    const data = await inflate(bytes, signal)
    const text = strFromU8(data)
    if (data.length >= 1024 * 1024) await yieldToNavigation(signal)
    return JSON.parse(text)
  }
  const geo = async (path: string) => {
    const { features } = await json<GeoJSON.FeatureCollection>(path)
    if (!Array.isArray(features)) throw Error('The map source did not return features.')
    return features.filter((f) => f.geometry && f.properties)
  }
  return { get, json, geo, signal, raw }
}
export type Reader = ReturnType<typeof reader>
