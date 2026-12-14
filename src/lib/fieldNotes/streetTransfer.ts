import { gunzipSync, strFromU8, strToU8 } from 'fflate'
import { ONLINE_LABEL_FONT, ONLINE_STYLE_CREDIT } from './streetStyle'
import {
  MAX_BYTES,
  planTiles,
  type Detail,
  archivePrefix,
  PREFIX,
  type Entry,
  basemapVersion,
  planet,
} from './streetTiles'
import type { MapBounds } from '@/lib/mapApps/places'
import type { StreetPolygon } from './streetPolygon'
type Selection = { polygon?: StreetPolygon; places: unknown[]; bounds: MapBounds; reason?: string }
export type Progress = { done: number; total: number; bytes: number }
export type Download = { selection: Selection; name: string; includeData: boolean; zoom?: Detail }
export interface TileCheckpoint {
  read(version: string, id: number): Promise<Uint8Array | undefined>
  save(version: string, id: number, body: Uint8Array): Promise<void>
}

export interface Output {
  checkpoint?: TileCheckpoint
  get(url: string): Promise<Uint8Array>
  write(filename: string, body: Uint8Array): Promise<void>
  append(body: Uint8Array): Promise<void>
  finish(prefix: Uint8Array): Promise<void>
}
const host = 'https://tiles.openfreemap.org'
export const fontRanges = ['0-255', '256-511', '512-767', '768-1023', '8192-8447']
const tooBig = () => Error('This download exceeds 40 MB. Zoom in or choose less detail.')

/** A frozen view, its filtered records and one version of the basemap. No network for data alone. */
export async function transfer(
  { selection, includeData, zoom }: Download,
  out: Output,
  signal: AbortSignal,
  onProgress: (p: Progress) => void,
) {
  const { bounds, places } = selection
  const { tiles, count } = zoom ? planTiles(bounds, zoom, selection.polygon) : { tiles: [], count: 0 }
  if (count !== tiles.length) throw Error('Too many tiles. Zoom in or choose less detail.')
  if (includeData && (!places.length || selection.reason)) throw Error('No data selected.')
  if (!zoom && !includeData) throw Error('Choose data or a basemap.')
  let done = 0,
    bytes = 0,
    received = 0
  const check = () => {
    if (signal.aborted) throw Error('Cancelled')
  }
  const report = () => {
    check()
    onProgress({ done, total: count, bytes })
  }
  const add = (size: number) => {
    check()
    bytes += size
    if (bytes > MAX_BYTES) throw tooBig()
  }
  const read = async (url: string) => {
    check()
    const body = await out.get(url)
    check()
    received += body.length
    if (received > MAX_BYTES) throw tooBig()
    if (body[0] === 31 && body[1] === 139) {
      const size = new DataView(body.buffer, body.byteOffset, body.byteLength).getUint32(body.length - 4, true)
      if (size > MAX_BYTES - bytes) throw tooBig()
      return gunzipSync(body)
    }
    return body
  }
  if (includeData) {
    const raw = strToU8(JSON.stringify(places))
    add(raw.length)
    await out.write('records.json', raw)
  }
  report()
  let version: string | undefined
  if (zoom) {
    const info = JSON.parse(strFromU8(await read(planet)))
    const template = info?.tiles?.[0]
    version = basemapVersion(template)
    if (!version || !Array.isArray(info.vector_layers) || !(info.maxzoom >= zoom))
      throw Error('The basemap source has changed. Try again later.')
    const metadata = strToU8(JSON.stringify({ vector_layers: info.vector_layers, attribution: ONLINE_STYLE_CREDIT }))
    add(PREFIX + metadata.length)
    await out.append(new Uint8Array(PREFIX))
    await out.append(metadata)
    for (const range of fontRanges) {
      const body = await read(host + '/fonts/' + encodeURIComponent(ONLINE_LABEL_FONT[0]) + '/' + range + '.pbf')
      if (body[0] !== 10) throw Error('Could not download the map font.')
      add(body.length)
      await out.write(range + '.pbf', body)
    }
    const entries: Entry[] = []
    // Two requests at a time, written in tile order. Never retain the entire basemap in memory.
    for (let i = 0; i < count; i += 2) {
      const pair = tiles.slice(i, i + 2)
      const bodies = await Promise.all(
        pair.map(async ({ id, z, x, y }) => {
          // A new planet must never contain cached tiles from the previous version.
          const cached = await out.checkpoint?.read(version!, id)
          if (cached && (!cached.length || cached[0] === 26)) return cached
          return read(template.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y)))
        }),
      )
      for (const [j, body] of bodies.entries()) {
        add(body.length)
        if (body.length && body[0] !== 26) throw Error('The server returned an invalid map tile.')
        await out.checkpoint?.save(version, pair[j].id, body)
        if (!body.length) continue // 204 for an empty tile
        entries.push({ id: pair[j].id, length: body.length })
        await out.append(body)
      }
      done += pair.length
      report()
    }
    await out.finish(archivePrefix(entries, bounds, zoom, metadata.length))
  }
  check()
  return { bytes, basemapVersion: version, tiles: count, records: includeData ? places.length : 0 }
}
