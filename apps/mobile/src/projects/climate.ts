import { decodeTile, selectBand, tilesInBounds, type Grid, type Product } from 'bc-climate/deckgl.mjs'
import { gunzipSync, strFromU8 } from 'fflate'
import type { SceneLayer } from '@/lib/mapApps/projectScene'
import type { View } from '../offline/area'
import type { Reader } from '../maps/source'

type Manifest = {
  format: string
  products: { id: string; path: string }[]
  grids: Record<string, { path: string }>
  scenario?: string
}
const maxBytes = 24 * 1024 * 1024
const maxCells = 45000

// Only pinned public releases. The shared decoder reads the archive's exact Float64 band.
// Hold a bounded set of blocks during chapter navigation and drop it on leaving the guide.
export class ClimateBlocks {
  private blocks = new Map<string, Uint8Array>()
  private size = 0
  private async read(r: Reader, url: string) {
    if (r.signal.aborted) throw Error('Cancelled')
    const hit = this.blocks.get(url)
    if (hit) return hit
    const raw = new Uint8Array(await (await r.get(url)).arrayBuffer())
    if (r.signal.aborted) throw Error('Cancelled')
    const bytes = raw[0] === 31 && raw[1] === 139 ? gunzipSync(raw) : raw
    if (bytes.length <= maxBytes) {
      while (this.size + bytes.length > maxBytes) {
        const key = this.blocks.keys().next().value!
        this.size -= this.blocks.get(key)!.length
        this.blocks.delete(key)
      }
      this.blocks.set(url, bytes)
      this.size += bytes.length
    }
    return bytes
  }
  async surface(r: Reader, layer: SceneLayer, view?: View) {
    const { data, climate: c } = layer.layer
    if (!c || !/^https:\/\/data\.map\.ahmad\.sh\/climate\/[\w-]+\/releases\/[a-f0-9]+\/manifest\.json$/.test(data))
      throw Error('Unsupported climate release.')
    const root = data.slice(0, data.lastIndexOf('/') + 1)
    const file = (path: string) => {
      if (!/^[\w./-]+$/.test(path) || path.includes('..')) throw Error('Invalid climate block.')
      return this.read(r, root + path)
    }
    const json = async <T>(path: string): Promise<T> => JSON.parse(strFromU8(await file(path)))
    const manifest = await json<Manifest>('manifest.json')
    const descriptor = manifest.products.find((p) => p.id === c.product)
    if (!descriptor || manifest.format !== 'bcdatamapper-native-grid-v1') throw Error('Unknown climate product.')
    const product = await json<Product>(descriptor.path)
    const { band, index } = selectBand(product, {
      horizon: c.horizon,
      percentile: c.percentile,
      measure: c.measure,
      baseline: c.baseline,
      season: c.season,
    })
    if (band.units !== c.units) throw Error('Climate units have changed.')
    const grid = await json<Grid>(manifest.grids[product.grid].path)
    const fine = !!c.minZoom
    if (fine && (!view || view.camera.z < c.minZoom!))
      throw Error('Zoom in to level ' + c.minZoom + ' and load the cells in view.')
    const tiles = tilesInBounds(grid, fine ? view?.bounds : undefined)
    // A small view on a block corner touches four 16,384-cell snow blocks. Decode
    // one at a time and count only intersecting cells towards the native layer limit.
    const bounds = fine ? view?.bounds : undefined
    if (bounds ? tiles.length > 8 : tiles.reduce((n, t) => n + t.count, 0) > maxCells)
      throw Error('Zoom in to read a smaller area, then load the cells again.')
    const features: GeoJSON.Feature[] = []
    for (const t of tiles) {
      const block = product.tiles.find((b) => b.id === t.id)
      if (!block) throw Error('Missing climate block.')
      const { indices } = await json<{ indices: number[] }>(t.geometry)
      const cells = decodeTile(grid, t, indices, await file(block.path), product, index)
      for (const f of cells.features) {
        if (bounds) {
          const [lo, , hi] = f.geometry.coordinates[0]
          if (hi[0] < bounds[0] || hi[1] < bounds[1] || lo[0] > bounds[2] || lo[1] > bounds[3]) continue
        }
        if (features.length >= maxCells) throw Error('Zoom in to read a smaller area, then load the cells again.')
        features.push({
          type: 'Feature',
          properties: { value: f.properties.value, cellId: f.properties.cellId },
          geometry: f.geometry,
        })
      }
    }
    if (!features.length) throw Error('No climate readings here. Try another area in B.C.')
    return { type: 'FeatureCollection' as const, features }
  }
}

type Numeric = {
  format: string
  label: string
  units: string
  tiles: { path: string }[]
  features: number
  style: { stops: { color: number[]; value: number }[] }
  attribution: string
}
export async function portalGrid(r: Reader, resolved: SceneLayer) {
  const path = resolved.layer.data
  const m = await r.json<Numeric>(path)
  if (m.format !== 'numeric-raster-polygons-v1' || m.features > maxCells || m.tiles.length > 12)
    throw Error('Unsupported numeric grid.')
  const features: GeoJSON.Feature[] = []
  for (const tile of m.tiles) {
    if (!/^tiles\/[\w-]+\.geojson\.gz$/.test(tile.path)) throw Error('Invalid grid path.')
    const part = await r.geo(path.slice(0, path.lastIndexOf('/') + 1) + tile.path)
    for (const f of part) features.push(f)
  }
  if (features.length !== m.features) throw Error('Incomplete climate grid.')
  const stops = m.style.stops.map((s) => ({
    value: s.value,
    color:
      '#' +
      s.color
        .slice(0, 3)
        .map((v) => v.toString(16).padStart(2, '0'))
        .join(''),
  }))
  const paint = ['interpolate', ['linear'], ['get', 'value'], ...stops.flatMap((s) => [s.value, s.color])]
  return {
    source: { type: 'FeatureCollection' as const, features },
    paint,
    units: m.units,
    legend: stops.map((s) => ({ label: s.value + ' ' + m.units, color: s.color })),
    credit: m.attribution,
  }
}
