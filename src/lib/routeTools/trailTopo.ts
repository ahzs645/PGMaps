/** Copernicus GLO-30 blocks built by scripts/mini-maps/hike_topo.py.
 * Only the selected route's blocks go to local storage. No route is uploaded. */
import { inflateSync, unzipSync } from 'fflate'
import { fromBase64, toBase64 } from '../bytes'
import { readRelief } from './relief'
import type { LngLat } from './geometry'

const N = 64
const missing = 'Detailed terrain is unavailable here. Coverage follows the BC guide routes.'
export const TOPO_LIMIT = 1200000
export const TOPO_CREDIT =
  'Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA. All rights reserved. The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30.'
export function topoKeys(points: readonly LngLat[]) {
  const parts = new Map<number, Set<string>>()
  let count = 0
  for (let k = 1; k < points.length; k++) {
    const [x, y] = points[k - 1],
      dx = (points[k][0] - x) * 2400,
      dy = (points[k][1] - y) * 3600
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 16))
    if (x < -140 || x > -112 || y < 47 || y > 60.5 || n > 500) throw Error(missing)
    for (let i = 0; i <= n; i++) {
      const a = x * 2400 + (dx * i) / n,
        b = y * 3600 + (dy * i) / n
      for (let tx = Math.floor((a - 46) / N); tx <= Math.floor((a + 46) / N); tx++) {
        const p = tx * N < -123 * 2400 ? 0 : tx * N < -121 * 2400 ? 1 : tx * N < -118 * 2400 ? 2 : 3
        const set = parts.get(p) ?? new Set<string>()
        parts.set(p, set)
        for (let ty = Math.floor((b - 46) / N); ty <= Math.floor((b + 46) / N); ty++) {
          const key = tx + '_' + ty
          if (!set.has(key) && ++count > 180)
            throw Error('Split the route into smaller sections to save detailed terrain.')
          set.add(key)
        }
      }
    }
  }
  return parts
}

function block(bytes: Uint8Array) {
  if (bytes.length > 9000) throw Error(missing)
  const data = inflateSync(bytes, { out: new Uint8Array(N * N * 2) })
  if (data.byteLength !== N * N * 2) throw Error(missing)
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const z = new Int16Array(N * N)
  for (let i = 0; i < z.length; i++) {
    const a =
      view.getInt16(i * 2, true) +
      (i % N ? z[i - 1] : 0) +
      (i >= N ? z[i - N] : 0) -
      (i >= N && i % N ? z[i - N - 1] : 0)
    if (a < -500 || a > 7000) throw Error(missing)
    z[i] = a
  }
  return z
}

export async function saveTopo(points: LngLat[], load: (part: number) => Promise<Uint8Array>) {
  const tiles: Record<string, string> = {}
  for (const [part, keys] of topoKeys(points)) {
    const files = unzipSync(await load(part), { filter: (f) => keys.has(f.name) && f.originalSize <= 9000 })
    for (const key of keys) {
      const b = files[key]
      if (!b) throw Error(missing)
      block(b)
      tiles[key] = toBase64(b)
    }
  }
  const json = JSON.stringify(tiles)
  if (!Object.keys(tiles).length || json.length > TOPO_LIMIT) throw Error(missing)
  return json
}

/** Render a square covering about 1.67 km with interpolated heights across tile seams. */
export function topoReader(text?: string) {
  if (!text || text.length > TOPO_LIMIT) return
  try {
    const tiles = JSON.parse(text)
    if (!tiles || typeof tiles !== 'object' || Array.isArray(tiles) || !Object.keys(tiles).length) return
    const cache = new Map<string, Int16Array>()
    function value(x: number, y: number) {
      const tx = Math.floor(x / N),
        ty = Math.floor(y / N),
        key = tx + '_' + ty
      let z = cache.get(key)
      if (!z) {
        if (typeof tiles[key] !== 'string' || tiles[key].length > 12000) throw Error(missing)
        z = block(fromBase64(tiles[key]))
        if (cache.size >= 12) cache.delete(cache.keys().next().value!)
        cache.set(key, z)
      }
      return z[(y - ty * N) * N + (x - tx * N)]
    }
    return ([lon, lat]: LngLat) => {
      try {
        const height = 54 / 3600,
          width = height / Math.cos((lat * Math.PI) / 180)
        const box = [lon - width / 2, lat + height / 2, width, height]
        let last = 0
        const diff: number[] = []
        for (let j = 0; j <= N; j++)
          for (let i = 0; i <= N; i++) {
            const x = (box[0] + (i * width) / N) * 2400,
              y = (box[1] - (j * height) / N) * 3600
            const a = Math.floor(x),
              b = Math.floor(y),
              u = x - a,
              v = y - b
            const z = Math.round(
              (1 - v) * ((1 - u) * value(a, b) + u * value(a + 1, b)) +
                v * ((1 - u) * value(a, b + 1) + u * value(a + 1, b + 1)),
            )
            diff.push(z - last)
            last = z
          }
        return readRelief(JSON.stringify([box, diff]), true)
      } catch {
        return
      }
    }
  } catch {
    return
  }
}
