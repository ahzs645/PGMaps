import { decodeTile, selectBand, tilesInBounds, type Grid, type Product } from 'bc-climate/deckgl.mjs'
import { bandSelection, scenarioName, storyBands } from '@/maps/project-story/adapters/climateBands'
import { strFromU8 } from 'fflate'
import { numericRasterColor, numericRasterLegend, parseNumericRasterManifest } from '@/lib/mapApps/numericRaster'
import { nativeMapData } from '../../modules/map-data'
import type { LayerDefinition, SceneLayer } from '@/lib/mapApps/projectScene'
import type { View } from '../offline/area'
import { decodeChunks, inflate, type Reader } from '../maps/source'

type Manifest = {
  format: string
  products: { id: string; path: string }[]
  grids: Record<string, { path: string }>
  scenario?: string
}
const maxBytes = 24 * 1024 * 1024
const maxCells = 45000

/** Report the source cell footprint, never the current camera scale. */
export function climateSummary(layer: SceneLayer, source?: GeoJSON.FeatureCollection) {
  const c = layer.layer.climate
  if (!c) return
  const shape = source?.features[0]?.geometry
  const ring = shape?.type === 'Polygon' && shape.coordinates[0]
  const size =
    ring && ring[2] && ring[0]
      ? [0, 1].map((i) => Number(Math.abs(ring[2][i] - ring[0][i]).toPrecision(4)) + '°').join(' × ')
      : undefined
  return [c.horizon, c.percentile?.toUpperCase(), c.season, c.units, size, c.minZoom ? 'Zoom ' + c.minZoom + '+' : '']
    .filter(Boolean)
    .join(' · ')
}

// Native-grid files are band-major Float64. The seasonal product has 468
// bands, but its story needs just 20. Copy those byte ranges as they arrive
// so a chapter change can use the same blocks within the 24 MiB limit.
async function projectBands(raw: Uint8Array, signal: AbortSignal, count: number, bands: number, keep: number[]) {
  const stride = count * Float64Array.BYTES_PER_ELEMENT
  if (!Number.isSafeInteger(stride) || stride < 0 || stride * keep.length > maxBytes)
    throw Error('Climate tile too large.')
  if (nativeMapData && stride && raw[0] === 31 && raw[1] === 139) return nativeMapData.gunzip(raw, stride, bands, keep)
  const output = new Uint8Array(stride * keep.length)
  let offset = 0
  await decodeChunks(raw, signal, (chunk) => {
    for (const [packed, band] of keep.entries()) {
      const start = band * stride
      const left = Math.max(offset, start)
      const right = Math.min(offset + chunk.length, start + stride)
      if (left < right) output.set(chunk.subarray(left - offset, right - offset), packed * stride + left - start)
    }
    offset += chunk.length
    if (offset > stride * bands) throw Error('Climate tile dimensions mismatch')
  })
  if (offset !== stride * bands) throw Error('Climate tile dimensions mismatch')
  return output
}

// Only pinned public releases. The shared decoder reads the archive's exact Float64 band.
// Hold a bounded set of blocks during chapter navigation and drop it on leaving the guide.
export class ClimateBlocks {
  private blocks = new Map<string, Uint8Array>()
  private size = 0
  private async read(r: Reader, url: string, subset?: { count: number; bands: number; keep: number[] }) {
    if (r.signal.aborted) throw Error('Cancelled')
    const key = subset ? url + '#' + subset.count + '/' + subset.bands + '/' + subset.keep.join(',') : url
    const hit = this.blocks.get(key)
    if (hit) {
      this.blocks.delete(key)
      this.blocks.set(key, hit)
      return hit
    }
    const raw = new Uint8Array(await (await r.get(url)).arrayBuffer())
    if (r.signal.aborted) throw Error('Cancelled')
    const bytes = subset
      ? await projectBands(raw, r.signal, subset.count, subset.bands, subset.keep)
      : await inflate(raw, r.signal)
    if (r.signal.aborted) throw Error('Cancelled')
    if (bytes.length <= maxBytes) {
      while (this.size + bytes.length > maxBytes) {
        const key = this.blocks.keys().next().value!
        this.size -= this.blocks.get(key)!.length
        this.blocks.delete(key)
      }
      this.size -= this.blocks.get(key)?.length ?? 0
      this.blocks.set(key, bytes)
      this.size += bytes.length
    }
    return bytes
  }
  async surface(r: Reader, layer: SceneLayer, view?: View, layers: LayerDefinition[] = []) {
    const { data, climate: c } = layer.layer
    if (!c || !/^https:\/\/data\.map\.ahmad\.sh\/climate\/[\w-]+\/releases\/[a-f0-9]+\/manifest\.json$/.test(data))
      throw Error('Unsupported climate release.')
    if (c.minZoom && (!view || view.camera.z < c.minZoom))
      throw Error('Zoom in to level ' + c.minZoom + ' to see the cells in view.')
    const root = data.slice(0, data.lastIndexOf('/') + 1)
    const url = (path: string) => {
      if (!/^[\w./-]+$/.test(path) || path.includes('..')) throw Error('Invalid climate block.')
      return root + path
    }
    const json = async <T>(path: string): Promise<T> => {
      const key = url(path)
      const bytes = await this.read(r, key)
      try {
        return JSON.parse(strFromU8(bytes))
      } catch {
        // A truncated response must not poison Retry. Keep completed blocks
        // and guard against evicting a newer request for this same resource.
        if (this.blocks.get(key) === bytes) {
          this.blocks.delete(key)
          this.size -= bytes.length
        }
        throw Error('Could not read the climate metadata.')
      }
    }
    const manifest = await json<Manifest>('manifest.json')
    const descriptor = manifest.products.find((p) => p.id === c.product)
    if (!descriptor || manifest.format !== 'bcdatamapper-native-grid-v1') throw Error('Unknown climate product.')
    const product = await json<Product>(descriptor.path)
    const { band, index } = selectBand(product, bandSelection(layer.layer))
    const keep = storyBands(layer.layer, layers, product, index).sort((a, b) => a - b)
    const subset = { ...product, bands: keep.map((i) => product.bands[i]) }
    const selected = keep.indexOf(index)
    if (band.units !== c.units) throw Error('Climate units have changed.')
    const grid = await json<Grid>(manifest.grids[product.grid].path)
    const fine = !!c.minZoom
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
      const [{ indices }, bytes] = await Promise.all([
        json<{ indices: number[] }>(t.geometry),
        this.read(r, url(block.path), { count: t.count, bands: product.bands.length, keep }),
      ])
      if (r.signal.aborted) throw Error('Cancelled')
      const cells = decodeTile(grid, t, indices, bytes, subset, selected)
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
    return { source: { type: 'FeatureCollection' as const, features }, scenario: scenarioName(manifest.scenario) }
  }
}

export async function portalGrid(r: Reader, resolved: SceneLayer) {
  const path = resolved.layer.data
  const m = parseNumericRasterManifest(await r.json(path))
  if (!m.features || !Number.isSafeInteger(m.features) || m.features > maxCells || m.tiles.length > 12)
    throw Error('Unsupported numeric grid.')
  const features: GeoJSON.Feature[] = []
  for (const tile of m.tiles) {
    if (!/^tiles\/[\w-]+\.geojson\.gz$/.test(tile.path)) throw Error('Invalid grid path.')
    const part = await r.geo(path.slice(0, path.lastIndexOf('/') + 1) + tile.path)
    for (const f of part) {
      if (features.length >= m.features) throw Error('Unexpected climate cells.')
      const [red, green, blue, alpha] = numericRasterColor(m.style, f.properties?.value)
      const climateColor = 'rgba(' + [red, green, blue, alpha / 255].join(',') + ')'
      features.push({ ...f, properties: { ...f.properties, climateColor } })
    }
  }
  if (features.length !== m.features) throw Error('Incomplete climate grid.')
  return {
    source: { type: 'FeatureCollection' as const, features },
    paint: ['get', 'climateColor'],
    sourceOpacity: m.style.opacity,
    units: m.units,
    legend: numericRasterLegend(m).entries,
    credit: m.attribution,
  }
}
