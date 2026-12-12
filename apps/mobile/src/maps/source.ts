import { gunzipSync, strFromU8 } from 'fflate'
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

export function reader(signal: AbortSignal, versions?: Version[]) {
  const raw = async (path: string) => {
    const response = await fetch(withBase(path), { signal })
    if (response.ok && versions && publicPath(path) && versions.length < 32)
      versions.push(sourceVersion(path, response.headers))
    return response
  }
  const get = async (path: string) => {
    const response = await raw(path)
    if (!response.ok) throw Error('Data request failed (' + response.status + ').')
    return response
  }
  const json = async <T>(path: string): Promise<T> => {
    const response = await get(path)
    if (!path.endsWith('.gz')) return response.json()
    // A host may have already removed a gzip content encoding.
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (signal.aborted) throw Error('Cancelled')
    return JSON.parse(strFromU8(bytes[0] === 31 && bytes[1] === 139 ? gunzipSync(bytes) : bytes))
  }
  const geo = async (path: string) => {
    const { features } = await json<GeoJSON.FeatureCollection>(path)
    if (!Array.isArray(features)) throw Error('The map source did not return features.')
    return features.filter((f) => f.geometry && f.properties)
  }
  return { get, json, geo, signal, raw }
}
export type Reader = ReturnType<typeof reader>
