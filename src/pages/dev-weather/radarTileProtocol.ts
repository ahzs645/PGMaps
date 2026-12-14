/**
 * Radar tiles in a colour table of the person's choosing (`src/lib/weather/radarEncoding.ts`):
 * `pgmaps-wxradar://<layer>/<time>/<z>/<x>/<y>?t=<table>` reads GeoMet's tile in the bin style,
 * keeps its bins, and colours them with the table registered under `<table>`. A change of table is
 * a new URL for the same bins, so it fetches nothing.
 */
import * as maplibregl from 'maplibre-gl'
import type { ColourTable } from '@/lib/weather/colourTable'
import { GEOMET_LAYERS, tileBbox3857, tileTemplate, type GeometLayerKey } from '@/lib/weather/geomet'
import { RAIN_ZR, SNOW_ZR, binColours, binStyleSld, colourBins, decodeBins } from '@/lib/weather/radarEncoding'

export const RADAR_TILE_PROTOCOL = 'pgmaps-wxradar'
export const RADAR_TILE_SIZE = 512
/** Tiles of bins kept in memory: 256 KB each, so 64 is 16 MB, a few views of a loop. */
export const RADAR_BINS_KEPT = 64

export type RadarLayerKey = Extract<GeometLayerKey, 'radarRain' | 'radarSnow'>

export const RADAR_ZR = { radarRain: RAIN_ZR, radarSnow: SNOW_ZR } as const

const tables = new Map<string, { table: ColourTable; lut: Uint8Array }>()

/** Makes a table drawable under `id`; the tile URLs carry the id. */
export function registerRadarTable(id: string, table: ColourTable) {
  tables.set(id, { table, lut: binColours(table) })
}

export function radarTileUrl(layer: RadarLayerKey, time: string, tableId: string) {
  return `${RADAR_TILE_PROTOCOL}://${layer}/${encodeURIComponent(time)}/{z}/{x}/{y}?t=${encodeURIComponent(tableId)}`
}

const TILE_PATH = /^pgmaps-wxradar:\/\/(radarRain|radarSnow)\/([^/]+)\/(\d+)\/(\d+)\/(\d+)\?t=(.+)$/

const kept = new Map<string, Uint8Array>()
function keep(key: string, bins: Uint8Array) {
  kept.delete(key)
  kept.set(key, bins)
  while (kept.size > RADAR_BINS_KEPT) kept.delete(kept.keys().next().value!)
}

const styles = new Map<RadarLayerKey, string>()
function binTemplate(layer: RadarLayerKey, time: string) {
  let sld = styles.get(layer)
  if (!sld) {
    sld = binStyleSld(GEOMET_LAYERS[layer].name, RADAR_ZR[layer])
    styles.set(layer, sld)
  }
  return tileTemplate(GEOMET_LAYERS[layer].name, { sld, time, size: RADAR_TILE_SIZE })
}

async function readBins(layer: RadarLayerKey, time: string, z: number, x: number, y: number, signal: AbortSignal) {
  const url = binTemplate(layer, time).replace('{bbox-epsg-3857}', tileBbox3857(z, x, y))
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`GeoMet answered ${response.status} for a radar tile.`)
  const type = response.headers.get('content-type') ?? ''
  // GeoMet answers a bad request with a 200 and an XML report.
  if (!type.startsWith('image/')) throw new Error('GeoMet did not return an image for a radar tile.')
  const bitmap = await createImageBitmap(await response.blob(), {
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  })
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('This browser cannot read a radar tile’s pixels.')
  context.drawImage(bitmap, 0, 0)
  bitmap.close()
  return decodeBins(context.getImageData(0, 0, canvas.width, canvas.height).data)
}

async function loadTile(params: { url: string }, abort: AbortController): Promise<{ data: ImageBitmap | null }> {
  const match = TILE_PATH.exec(params.url)
  if (!match) throw new Error(`Not a radar tile: ${params.url}`)
  const layer = match[1] as RadarLayerKey
  const time = decodeURIComponent(match[2])
  const [z, x, y] = match.slice(3, 6).map(Number)
  const colours = tables.get(decodeURIComponent(match[6]))
  if (!colours) throw new Error('The radar colour table is not loaded.')
  const key = `${layer}/${time}/${z}/${x}/${y}`
  let bins = kept.get(key)
  if (!bins) {
    bins = await readBins(layer, time, z, x, y, abort.signal)
    keep(key, bins)
  }
  const start = performance.now()
  const rgba = colourBins(bins, colours.lut)
  performance.measure('pgmaps-wxradar-colour', { start, end: performance.now() })
  const side = Math.sqrt(bins.length)
  return { data: await createImageBitmap(new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, side, side)) }
}

let registered = false
export function registerRadarTiles() {
  if (registered) return
  registered = true
  maplibregl.addProtocol(RADAR_TILE_PROTOCOL, loadTile as unknown as Parameters<typeof maplibregl.addProtocol>[1])
}
