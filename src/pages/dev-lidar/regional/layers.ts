import proj4 from 'proj4'
import type { FeatureCollection, Point } from 'geojson'
import { BC_ALBERS, CSRS_TOWGS84 } from '@/lib/geo/projectedCrs'
import catalog from './data/catalog.json'

const urls = import.meta.glob('./data/*.grid', { query: '?url&no-inline', import: 'default', eager: true }) as Record<
  string,
  string
>
const albers = BC_ALBERS.replace('+datum=NAD83', `+ellps=GRS80 ${CSRS_TOWGS84}`)
export const regionalSource = catalog.source
export const topCount = catalog.treetops
export const regionalLayers = catalog.layers.map((layer) => ({
  ...layer,
  colors:
    layer.id === 'bem' ? ['#193155', '#5999a6', '#efda98', '#a8523d'] : ['#fff6d9', '#87d8ae', '#138a82', '#10345a'],
}))
export type RegionalLayer = (typeof regionalLayers)[number]

async function read(file: string, signal: AbortSignal) {
  const response = await fetch(urls['./data/' + file], { signal })
  if (!response.ok || !response.body) throw Error('Regional layer unavailable')
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
}

export function decodeGrid(layer: RegionalLayer, buffer: ArrayBuffer) {
  const values = layer.resolution === 1 ? new Uint16Array(buffer) : new Float32Array(buffer)
  if (values.length !== layer.width * layer.height) throw Error('Regional grid dimensions differ from catalog')
  function value(i: number) {
    const raw = values[i]
    return layer.resolution === 1 ? (raw === 65535 ? NaN : raw / 100 + layer.offset) : raw
  }
  function sample(lon: number, lat: number) {
    const [x, y] = proj4('EPSG:4326', albers, [lon, lat])
    const col = Math.floor((x - layer.left) / layer.resolution),
      row = Math.floor((layer.top - y) / layer.resolution)
    if (col < 0 || row < 0 || col >= layer.width || row >= layer.height) return null
    const v = value(row * layer.width + col)
    return Number.isFinite(v) ? v : null
  }
  return { sample, value }
}

/** Every cell of a layer, `NaN` where it has none. */
export async function regionalValues(layer: RegionalLayer, signal: AbortSignal) {
  const { value } = decodeGrid(layer, await read(layer.file, signal))
  return Float32Array.from({ length: layer.width * layer.height }, (_, i) => value(i))
}

export async function regionalGrid(layer: RegionalLayer, signal: AbortSignal) {
  const { sample, value } = decodeGrid(layer, await read(layer.file, signal))
  const canvas = document.createElement('canvas')
  canvas.width = layer.width
  canvas.height = layer.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw Error('Regional grid rendering unavailable')
  const image = ctx.createImageData(layer.width, layer.height)
  const rgb = layer.colors.map((hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)))
  const lookup = Uint8ClampedArray.from({ length: 256 * 4 }, (_, i) => {
    if (i % 4 === 3) return 255
    const pos = (Math.floor(i / 4) * (rgb.length - 1)) / 255
    const j = Math.min(Math.floor(pos), rgb.length - 2)
    return rgb[j][i % 4] + (pos - j) * (rgb[j + 1][i % 4] - rgb[j][i % 4])
  })
  const pixels = new Uint32Array(image.data.buffer)
  const palette = new Uint32Array(lookup.buffer)
  for (let i = 0; i < pixels.length; i++) {
    const v = value(i)
    if (Number.isFinite(v))
      pixels[i] =
        palette[Math.max(0, Math.min(255, Math.round(((v - layer.min) * 255) / (layer.max - layer.min || 1))))]
  }
  ctx.putImageData(image, 0, 0)
  return { canvas, sample }
}

export async function regionalTops(signal: AbortSignal): Promise<FeatureCollection<Point>> {
  const values = new Float64Array(await read('tops.grid', signal))
  if (values.length !== topCount * 3) throw Error('Unexpected regional treetop count')
  return {
    type: 'FeatureCollection',
    features: Array.from({ length: topCount }, (_, i) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [values[3 * i], values[3 * i + 1]] },
      properties: { height_m: values[3 * i + 2] },
    })),
  }
}
