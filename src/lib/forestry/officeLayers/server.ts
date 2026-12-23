/** Asking a server what layers it has, and reading one round an area. `fetch` is passed in. */
import type { Fetch, RawFeature } from '../wfsReads'
import { cleanAddress, layerId, parseList, type FoundLayer, type OfficeLayer } from './model'

export type Bounds = [west: number, south: number, east: number, north: number]
/** Past this many records the read stops, and says it is part of the layer. */
export const MOST_RECORDS = 10_000
const PAGE = 1000

type Answer = Awaited<ReturnType<Fetch>> & { text?(): Promise<string> }
/** Why a read failed, in words for the person who pasted the address. */
export class ServerFailure extends Error {
  readonly needsKey: boolean
  constructor(message: string, needsKey = false) {
    super(message)
    this.needsKey = needsKey
  }
}
const NEEDS_KEY = 'This server wants a key. Ask whoever runs it for a token, then paste it in the key box.'

function withParams(address: string, params: Record<string, string>, key?: string) {
  const url = new URL(address)
  // WFS servers read their parameters in any case, so an address that has them already is not asked twice.
  for (const name of Object.keys(params))
    for (const had of [...url.searchParams.keys()])
      if (had.toLowerCase() === name.toLowerCase()) url.searchParams.delete(had)
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value)
  if (key) url.searchParams.set('token', key)
  return url.href
}

async function ask(url: string, fetch: Fetch, signal?: AbortSignal): Promise<Answer> {
  let answer: Answer
  try {
    answer = await fetch(url, { signal })
  } catch (e) {
    signal?.throwIfAborted()
    if (e instanceof ServerFailure) throw e
    // A refused cross-site read and an unreachable server look the same to a page.
    throw new ServerFailure(
      `${new URL(url).host} could not be read from this browser. If it only works on your office network, connect to that first. If it opens in another tab, whoever runs it has to allow this site (CORS).`,
    )
  }
  if ([401, 403, 407, 498, 499].includes(answer.status)) throw new ServerFailure(NEEDS_KEY, true)
  if (!answer.ok) throw new ServerFailure(`The server answered ${answer.status}.`)
  return answer
}

type Json = Record<string, unknown>
const record = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {})
const rows = (v: unknown): Json[] => (Array.isArray(v) ? v.map(record) : [])

/** ArcGIS answers 200 with the refusal inside. */
function arcgisAnswer(body: unknown): Json {
  const json = record(body)
  if (!json.error) return json
  const { code, message } = record(json.error)
  if ([401, 403, 498, 499].includes(Number(code))) throw new ServerFailure(NEEDS_KEY, true)
  throw new ServerFailure(`The server said: ${String(message || 'the request failed')}.`)
}
async function json(answer: Answer): Promise<unknown> {
  try {
    return await answer.json()
  } catch {
    throw new ServerFailure('The server sent a page, not map data. Check the address.')
  }
}

const ARCGIS = /^(.*\/(?:Feature|Map)Server)(?:\/(\d+))?(?:\/query)?\/?$/i
const isWfs = (url: URL) =>
  /\/(wfs|ows)\/?$/i.test(url.pathname) ||
  [...url.searchParams].some(([k, v]) => /^service$/i.test(k) && /^wfs$/i.test(v))
const nameFrom = (url: URL) =>
  decodeURIComponent(url.pathname.split('/').filter(Boolean).at(-1) ?? url.host)
    .replace(/\.[a-z]+$/i, '')
    .replace(/[_-]+/g, ' ')

/** What is at an address: one layer, a server's list of them, or an office's own list. */
export async function findLayers(
  typed: string,
  { fetch, key, signal }: { fetch: Fetch; key?: string; signal?: AbortSignal },
): Promise<FoundLayer[]> {
  const url = cleanAddress(typed)
  const arcgis = ARCGIS.exec(url.origin + url.pathname)
  if (arcgis) {
    const [, service, index] = arcgis
    const read = async (at: string) =>
      arcgisAnswer(await json(await ask(withParams(at, { f: 'json' }, key), fetch, signal)))
    if (index !== undefined) {
      const layer = await read(`${service}/${index}`)
      if (!layer.geometryType) throw new ServerFailure('That address is a table or a group, with no shapes to draw.')
      return [{ name: String(layer.name ?? 'Layer'), kind: 'arcgis', url: `${service}/${index}` }]
    }
    const found = rows((await read(service)).layers)
      .filter((l) => l.type !== 'Group Layer' && l.type !== 'Raster Layer' && !l.subLayerIds)
      .map((l): FoundLayer => ({ name: String(l.name ?? l.id), kind: 'arcgis', url: `${service}/${String(l.id)}` }))
    if (!found.length) throw new ServerFailure('The server has no map layers at that address.')
    return found
  }
  if (isWfs(url)) {
    const base = url.origin + url.pathname
    const answer = await ask(
      withParams(url.href, { service: 'WFS', request: 'GetCapabilities', version: '2.0.0' }, key),
      fetch,
      signal,
    )
    const found = featureTypes((await answer.text?.()) ?? '')
    if (!found.length) throw new ServerFailure('The server listed no layers at that address.')
    return found.map(({ name, title }) => ({ name: title || name, kind: 'wfs', url: base, typeName: name }))
  }
  if (/\/rest\/services\/?$/i.test(url.pathname))
    throw new ServerFailure(
      'That is the whole server. Open the layer you want and paste its address, ending in a number.',
    )
  const answer = await ask(withParams(url.href, {}, key), fetch, signal)
  const body = await json(answer)
  const list = parseList(body, url.href)
  if (list?.length) return list
  if (!featuresOf(body)) throw new ServerFailure('There is no GeoJSON or layer list at that address.')
  return [{ name: nameFrom(url), kind: 'file', url: url.href }]
}

const entity = (s: string) =>
  s
    .replace(/<!\[CDATA\[(.*?)\]\]>/gs, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .trim()
/** The layers a WFS lists. Read as text, so it works away from a page too. */
export function featureTypes(xml: string) {
  return [...xml.matchAll(/<(?:\w+:)?FeatureType[\s>](.*?)<\/(?:\w+:)?FeatureType>/gs)].flatMap(([, body]) => {
    const tag = (t: string) =>
      entity(new RegExp(`<(?:\\w+:)?${t}[^>]*>(.*?)</(?:\\w+:)?${t}>`, 's').exec(body)?.[1] ?? '')
    return tag('Name') ? [{ name: tag('Name'), title: tag('Title') }] : []
  })
}

/** Whether a shape's own box meets the area's. */
function reaches({ geometry }: RawFeature, [west, south, east, north]: Bounds) {
  const box = [Infinity, Infinity, -Infinity, -Infinity]
  const over = (v: unknown): void => {
    if (!Array.isArray(v)) return
    if (typeof v[0] !== 'number') return v.forEach(over)
    box[0] = Math.min(box[0], v[0])
    box[1] = Math.min(box[1], v[1])
    box[2] = Math.max(box[2], v[0])
    box[3] = Math.max(box[3], v[1])
  }
  const g = geometry as { coordinates?: unknown; geometries?: { coordinates?: unknown }[] } | null
  for (const part of g?.geometries ?? [g]) over(part?.coordinates)
  return box[0] <= east && box[2] >= west && box[1] <= north && box[3] >= south
}

function featuresOf(body: unknown): RawFeature[] | null {
  const b = record(body)
  if (b.type === 'Feature') return [body as RawFeature]
  return b.type === 'FeatureCollection' && Array.isArray(b.features) ? (b.features as RawFeature[]) : null
}
const lngLat = (features: readonly RawFeature[]) => {
  let c: unknown = features.find((f) => f.geometry && 'coordinates' in f.geometry)?.geometry
  c = record(c).coordinates
  while (Array.isArray(c) && Array.isArray(c[0])) c = c[0]
  return !Array.isArray(c) || (Math.abs(Number(c[0])) <= 180 && Math.abs(Number(c[1])) <= 90)
}

/** Every record of a layer that could touch the box, WGS84. Only the box is sent, and only to that server. */
export async function readOffice(
  layer: Pick<OfficeLayer, 'kind' | 'url' | 'typeName'>,
  bounds: Bounds,
  { fetch, key, signal }: { fetch: Fetch; key?: string; signal?: AbortSignal },
): Promise<{ features: RawFeature[]; part: boolean }> {
  const box = bounds.map((n) => n.toFixed(5)).join(',')
  if (layer.kind === 'file') {
    const features = featuresOf(await json(await ask(withParams(layer.url, {}, key), fetch, signal)))
    if (!features) throw new ServerFailure('There is no GeoJSON at that address any more.')
    if (!lngLat(features))
      throw new ServerFailure('That file is not in longitude and latitude (WGS84). Export it again in WGS84.')
    const near = features.filter((f) => reaches(f, bounds))
    return { features: near.slice(0, MOST_RECORDS), part: near.length > MOST_RECORDS }
  }
  const page = (from: number) =>
    layer.kind === 'arcgis'
      ? withParams(
          layer.url + '/query',
          {
            where: '1=1',
            geometry: box,
            geometryType: 'esriGeometryEnvelope',
            inSR: '4326',
            outSR: '4326',
            spatialRel: 'esriSpatialRelIntersects',
            // Shapes only: no field is asked for, so nothing about a person or company comes back.
            outFields: '',
            returnGeometry: 'true',
            geometryPrecision: '6',
            ...(from ? { resultOffset: String(from) } : {}),
            resultRecordCount: String(PAGE),
            f: 'geojson',
          },
          key,
        )
      : withParams(
          layer.url,
          {
            service: 'WFS',
            version: '2.0.0',
            request: 'GetFeature',
            typeNames: layer.typeName ?? '',
            outputFormat: 'application/json',
            srsName: 'EPSG:4326',
            bbox: box + ',EPSG:4326',
            count: String(PAGE),
            ...(from ? { startIndex: String(from) } : {}),
          },
          key,
        )
  const all: RawFeature[] = []
  for (;;) {
    const body = arcgisAnswer(await json(await ask(page(all.length), fetch, signal)))
    const features = featuresOf(body)
    if (!features) throw new ServerFailure('The server cannot send this layer as GeoJSON.')
    if (!lngLat(features)) throw new ServerFailure('The server did not send longitude and latitude (WGS84).')
    all.push(...features.map((f) => ({ id: f.id, geometry: f.geometry, properties: {} })))
    const more =
      body.exceededTransferLimit === true ||
      record(body.properties).exceededTransferLimit === true ||
      (layer.kind === 'wfs' && features.length >= PAGE)
    if (!more || !features.length) return { features: all, part: more && !features.length }
    if (all.length >= MOST_RECORDS) return { features: all.slice(0, MOST_RECORDS), part: true }
  }
}
export { layerId }
