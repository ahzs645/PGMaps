/**
 * An office's own map layers, read from its own server: ArcGIS Server, Portal or Online, a WFS (GeoServer,
 * QGIS Server), or a plain file on a web server. Kept as addresses in this browser. The records are read
 * by the browser straight from that server and are never sent to PGMaps or anywhere else.
 *
 * DOM- and network-free: `fetch` is passed in.
 */
export type LayerKind = 'arcgis' | 'wfs' | 'file'
/** What a layer does to a plan. The first two take ground away on the open ground map. */
export const USES = [
  { id: 'out', label: 'Keep blocks out' },
  { id: 'avoid', label: 'Stay out if you can' },
  { id: 'reference', label: 'Just show it' },
] as const
export type LayerUse = (typeof USES)[number]['id']

export interface OfficeLayer {
  id: string
  /** What the planner calls it. */
  name: string
  kind: LayerKind
  /** The layer's own address: an ArcGIS layer, a WFS or a file. Never holds a key. */
  url: string
  /** The WFS's name for the layer. */
  typeName?: string
  use: LayerUse
}
/** A layer a server says it has, before it is chosen. */
export type FoundLayer = Pick<OfficeLayer, 'name' | 'kind' | 'url' | 'typeName'> & { use?: LayerUse }

/** The most kept at once: each takes one place in the open ground map's grid. */
export const MOST_LAYERS = 8
/** A list of layers an office puts on its web server, so one address connects them all. */
export const LIST_FORMAT = 'pgmaps-office-layers/v1'

const text = (v: unknown, most: number) => (typeof v === 'string' ? v.trim().slice(0, most) : '')

/** An address as it is kept: whole, https (or this computer), with no key or name in it. */
export function cleanAddress(value: string, base?: string): URL {
  let url: URL
  const typed = value.trim()
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(typed) || base ? typed : 'https://' + typed, base)
  } catch {
    throw Error('That is not a web address. It should look like https://maps.example.ca/arcgis/rest/services/….')
  }
  const here = ['localhost', '127.0.0.1'].includes(url.hostname)
  if (url.protocol === 'http:' && !here)
    throw Error('Browsers only let this site read https addresses. Ask whoever runs the server for its https address.')
  if (!['https:', 'http:'].includes(url.protocol)) throw Error('Use an address that starts with https://.')
  if (url.username || url.password)
    throw Error('Take the user name and password out of the address. A key goes in its own box.')
  url.hash = ''
  for (const key of [...url.searchParams.keys()])
    if (/^(token|access_token|key|apikey|api_key|authkey|sig|signature)$/i.test(key))
      throw Error(`Take “${key}” out of the address and put it in the key box, so it is not saved.`)
  return url
}

export function parseLayer(value: unknown, base?: string): OfficeLayer | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  const name = text(v.name, 80)
  const kind = v.kind
  const use = USES.find((u) => u.id === v.use)?.id ?? 'reference'
  if (!name || (kind !== 'arcgis' && kind !== 'wfs' && kind !== 'file')) return null
  const typeName = text(v.typeName, 200)
  if (kind === 'wfs' && !typeName) return null
  try {
    const url = cleanAddress(text(v.url, 2000), base).href
    return { id: text(v.id, 60) || layerId(url, typeName), name, kind, url, use, ...(typeName ? { typeName } : {}) }
  } catch {
    return null
  }
}

/** The same layer added twice is one layer. */
export function layerId(url: string, typeName = '') {
  let hash = 5381
  for (const c of url + '|' + typeName) hash = ((hash * 33) ^ c.charCodeAt(0)) >>> 0
  return 'office-' + hash.toString(36)
}

export function parseLayers(value: unknown): OfficeLayer[] {
  if (!Array.isArray(value)) return []
  const kept = new Map<string, OfficeLayer>()
  for (const v of value) {
    const layer = parseLayer(v)
    if (layer) kept.set(layer.id, layer)
  }
  return [...kept.values()].slice(0, MOST_LAYERS)
}

/** An office's published list, for `parseLayer`'s fields and addresses relative to the list's own. */
export function parseList(value: unknown, base: string): FoundLayer[] | null {
  const v = value as { format?: unknown; layers?: unknown } | null
  if (v?.format !== LIST_FORMAT || !Array.isArray(v.layers)) return null
  return v.layers.flatMap((l) => parseLayer(l, base) ?? []).map(({ id: _id, ...rest }) => rest)
}
export const layerList = (layers: readonly OfficeLayer[]) =>
  JSON.stringify({ format: LIST_FORMAT, layers: layers.map(({ id: _id, ...rest }) => rest) }, null, 2) + '\n'
