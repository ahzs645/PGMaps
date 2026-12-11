import { decode } from 'fast-png'
import {
  decodeTerrariumElevation,
  demTileUrl,
  lngLatToWorldPixel,
  DEM_TILE_SIZE,
} from '@pgmaps/geo-toolkit/terrain/terrain'
import { haversineKm } from '@/lib/geo'
import type { Reader } from '../maps/source'

export function sampleTrail(line: GeoJSON.Position[]) {
  const distances = [0]
  for (let i = 1; i < line.length; i++) {
    const [x, y] = line[i - 1],
      [lng, lat] = line[i]
    distances.push(distances[i - 1] + haversineKm(y, x, lat, lng) * 1000)
  }
  const length = distances.at(-1)!
  if (!length) return
  const steps = Math.min(39, Math.max(1, Math.ceil(length / 30)))
  let j = 1
  const samples = Array.from({ length: steps + 1 }, (_, i) => {
    const m = (i * length) / steps
    while (j < distances.length - 1 && distances[j] <= m) j++
    const [a, b] = line[j - 1],
      [x, y] = line[j]
    const f = (m - distances[j - 1]) / (distances[j] - distances[j - 1] || 1)
    return { m, lng: a + f * (x - a), lat: b + f * (y - b) }
  })
  return { length, samples }
}
export type Trail = NonNullable<ReturnType<typeof sampleTrail>>

export async function elevation(r: Reader, trail: Trail) {
  const points = trail.samples.map(({ lng, lat }) => {
    const [x, y] = lngLatToWorldPixel(lng, lat, 13).map(Math.floor)
    const size = DEM_TILE_SIZE
    return { url: demTileUrl(Math.floor(x / size), Math.floor(y / size), 13), index: (y % size) * size + (x % size) }
  })
  const urls = new Set(points.map((p) => p.url))
  if (urls.size > 10) throw Error('Choose a shorter trail for elevation.')
  const values: number[] = []
  for (const url of urls) {
    const bytes = await (await r.get(url)).arrayBuffer()
    if (r.signal.aborted) throw Error('Cancelled')
    const { data, depth, channels, width, height } = decode(new Uint8Array(bytes))
    if (width !== DEM_TILE_SIZE || height !== DEM_TILE_SIZE || channels < 3 || depth !== 8)
      throw Error('Unexpected terrain tile format.')
    points.forEach((p, i) => {
      if (p.url !== url) return
      const j = p.index * channels
      values[i] = Math.round(decodeTerrariumElevation(data[j], data[j + 1], data[j + 2]))
    })
  }
  return values
}
