import { VectorTile } from '@mapbox/vector-tile'
import Pbf from 'pbf'
import {
  DEM_TILE_SIZE,
  demTileRange,
  demResolutionMeters,
  lngLatToWorldPixel,
  loadElevationGrid,
  worldPixelToLngLat,
} from '@pgmaps/geo-toolkit/terrain'
import { ChannelField } from '@/lib/cloudburst/current'
import { basemapVersion, planet } from '@/lib/fieldNotes/streetTiles'
import { clamp, type Options, type View } from '@/lib/cloudburst/model'
import { border, coverage, margin, paddedSize, size } from '@/lib/cloudburst/navigation'

export type Label = {
  name: string
  town?: boolean
  kind: 'places' | 'peaks' | 'water' | 'streets'
  u: number
  v: number
}
type Tile = { tile: VectorTile; x: number; y: number }
export type Landscape = Awaited<ReturnType<typeof readLandscape>>

// One square study area in world pixels. Leave enough room for bilinear sampling.
function windowFor(view: View, pad = 0) {
  const zoom = Math.min(14, Math.floor(view.zoom) - 1)
  const width = DEM_TILE_SIZE * 2 ** zoom
  const span = DEM_TILE_SIZE * 2.8 * 2 ** (zoom - view.zoom)
  const [x, y] = lngLatToWorldPixel(view.lon, view.lat, zoom)
  const left = clamp(x - span / 2, 1, width - span - 1),
    top = clamp(y - span / 2, 1, width - span - 1)
  const extra = span * pad + 1
  const [west, north] = worldPixelToLngLat(left - extra, top - extra, zoom)
  const [east, south] = worldPixelToLngLat(left + span + extra, top + span + extra, zoom)
  const range = demTileRange([west, south, east, north], zoom)
  // Street grids and directed river segments arrive at vector zoom 12.
  const detailZoom = Math.min(14, Math.floor(view.zoom))
  const detail = demTileRange([west, south, east, north], detailZoom)
  const factor = 2 ** (detailZoom - zoom)
  return { left, top, span, range, detail, factor }
}
export function pan(view: View, east: number, south: number): View {
  const { left, top, span, range } = windowFor(view)
  const [lon, lat] = worldPixelToLngLat(left + span * (0.5 + east), top + span * (0.5 + south), range.zoom)
  return { zoom: view.zoom, lon: clamp(lon, -180, 180), lat: clamp(lat, -85, 85) }
}

// Measure against the last painted centre, even when a read completed
// partway through the drag. A queued read is never a new gesture origin.
export function offsetFrom({ area }: Landscape, view: View) {
  const [x, y] = lngLatToWorldPixel(view.lon, view.lat, area.range.zoom)
  return { east: (x - area.left) / area.span - 0.5, south: (y - area.top) / area.span - 0.5 }
}

// A gesture often crosses the same tiles several times. Keep only recent
// decoded tiles in memory, never a second offline archive.
const vectorCache = new Map<string, VectorTile>()
const tileLimit = 36
async function readTile(url: string, signal: AbortSignal) {
  const cached = vectorCache.get(url)
  if (cached) {
    vectorCache.delete(url)
    vectorCache.set(url, cached)
    return cached
  }
  const response = await fetch(url, { signal })
  if (!response.ok) throw Error('Map detail unavailable')
  const tile = new VectorTile(new Pbf(new Uint8Array(await response.arrayBuffer())))
  if (!signal.aborted) {
    vectorCache.set(url, tile)
    if (vectorCache.size > tileLimit) vectorCache.delete(vectorCache.keys().next().value!)
  }
  return tile
}
let version: string | undefined
async function vectors({ detail: range }: ReturnType<typeof windowFor>, signal: AbortSignal) {
  if (!version) {
    const res = await fetch(planet, { signal })
    version = basemapVersion((await res.json()).tiles?.[0])
    if (!version) throw Error('Street source unavailable')
  }
  const tiles: Promise<Tile | null>[] = []
  for (let y = range.minY; y <= range.maxY; y++)
    for (let x = range.minX; x <= range.maxX; x++) {
      const url = planet + '/' + version + '/' + range.zoom + '/' + x + '/' + y + '.pbf'
      tiles.push(
        readTile(url, signal).then(
          (tile) => ({ x, y, tile }),
          () => null,
        ),
      )
    }
  return (await Promise.all(tiles)).filter((tile) => tile !== null)
}
type Area = ReturnType<typeof windowFor>
function covers(outer: Area['range'], inner: Area['range']) {
  return (
    outer.zoom === inner.zoom &&
    outer.minX <= inner.minX &&
    outer.minY <= inner.minY &&
    outer.maxX >= inner.maxX &&
    outer.maxY >= inner.maxY
  )
}

// Dragging often changes the centre many times within one tile range. Keep
// the download and sample its mosaic at the most recent covered centre.
export function landscapeRequest(view: View) {
  const area = windowFor(view, margin)
  // Keep the same tile budgets as a normal view, including near integer
  // zooms where the surrounding margin can span many more street tiles.
  const visible = windowFor(view)
  if (area.range.tileCount > 9) area.range = visible.range
  if (area.detail.tileCount > 16) area.detail = visible.detail
  const controller = new AbortController()
  return {
    get target() {
      return view
    },
    follow(next: View) {
      const nextArea = windowFor(next)
      if (!covers(area.range, nextArea.range) || !covers(area.detail, nextArea.detail)) return false
      view = next
      return true
    },
    abort: () => controller.abort(),
    read: () => readLandscape(area, controller.signal, () => view),
  }
}

async function readLandscape(source: Area, signal: AbortSignal, target: () => View) {
  const { range } = source
  const [{ grid }, detail] = await Promise.all([
    loadElevationGrid({ range, signal }),
    vectors(source, signal).catch(() => null),
  ])
  signal.throwIfAborted()
  const view = target()
  const area = windowFor(view)
  const { left, top, span } = area
  const { minX, minY, maxX, maxY, tileCount } = area.detail
  const complete = detail?.filter(({ x, y }) => x >= minX && x <= maxX && y >= minY && y <= maxY)
  const tiles = complete?.length === tileCount ? detail : null
  let min = Infinity,
    max = -Infinity
  const ground = new Float32Array(size * size)
  const padded = new Float32Array(paddedSize * paddedSize)
  // Preview only. Beyond the last available tile, extend its edge until
  // the next read completes. Never include that margin in drainage or stats.
  const sample = (origin: number, i: number, lo: number, hi: number) =>
    clamp(origin + (i * span) / (size - 1), lo * DEM_TILE_SIZE + 0.5, (hi + 1) * DEM_TILE_SIZE - 1)
  for (let y = -border; y < size + border; y++) {
    const py = sample(top, y, range.minY, range.maxY)
    for (let x = -border; x < size + border; x++) {
      let h = grid.elevationAtWorldPixel(sample(left, x, range.minX, range.maxX), py)
      const outside = x < 0 || x >= size || y < 0 || y >= size
      if (outside && !Number.isFinite(h)) {
        // A missing tile beyond the cut edge must not break a complete view.
        h = grid.elevationAtWorldPixel(
          left + (clamp(x, 0, size - 1) * span) / (size - 1),
          top + (clamp(y, 0, size - 1) * span) / (size - 1),
        )
      }
      if (!Number.isFinite(h)) throw Error('Missing elevation')
      padded[(y + border) * paddedSize + x + border] = h
      if (outside) continue
      min = Math.min(min, h)
      max = Math.max(max, h)
      ground[y * size + x] = h
    }
  }
  const metres = span * demResolutionMeters(view.lat, range.zoom)
  return { ground, padded, min, max, tiles, area, metres, view }
}

// All textures share the same origin, extent and pixel centres. Tile buffers
// outside the nominal bounds are useful for tangents, but must not double ink.
function visit(
  ctx: CanvasRenderingContext2D,
  data: Landscape,
  layers: string[],
  draw: (
    layer: string,
    feature: ReturnType<VectorTile['layers'][string]['feature']>,
    x: number,
    y: number,
    scale: number,
  ) => void,
) {
  const { left, top, span, factor } = data.area
  const width = ctx.canvas.width
  ctx.clearRect(0, 0, width, width)
  for (const { x, y, tile } of data.tiles ?? []) {
    const u = (((DEM_TILE_SIZE * x) / factor - left) / span + margin) / coverage
    const v = (((DEM_TILE_SIZE * y) / factor - top) / span + margin) / coverage
    const tileWidth = DEM_TILE_SIZE / (span * factor * coverage)
    ctx.save()
    ctx.beginPath()
    ctx.rect(u * width, v * width, tileWidth * width, tileWidth * width)
    ctx.clip()
    for (const layer of layers) {
      const source = tile.layers[layer]
      if (!source) continue
      for (let i = 0; i < source.length; i++) {
        const feature = source.feature(i)
        const ratio = tileWidth / feature.extent
        const [a, b, c, d] = feature.bbox()
        if (u + a * ratio > 1 || v + b * ratio > 1 || u + c * ratio < 0 || v + d * ratio < 0) continue
        draw(layer, feature, u, v, ratio)
      }
    }
    ctx.restore()
  }
}

function trace(
  ctx: CanvasRenderingContext2D,
  lines: { x: number; y: number }[][],
  u: number,
  v: number,
  ratio: number,
) {
  const width = ctx.canvas.width
  ctx.beginPath()
  for (const line of lines) {
    for (const [j, p] of line.entries()) {
      const px = (u + p.x * ratio) * width,
        py = (v + p.y * ratio) * width
      if (!j) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
  }
}

/** The mask encodes the shoreline in alpha and distinguishes rivers from
 * lakes in red. Rain depth stays separate so Drain leaves the rivers flowing. */
export function drawChannels(ctx: CanvasRenderingContext2D, data: Landscape) {
  const field = new ChannelField(paddedSize)
  let visible = false
  visit(ctx, data, ['water', 'waterway'], (layer, feature, u, v, ratio) => {
    const kind = String(feature.properties.class)
    const river = kind === 'river' || kind === 'canal'
    const lines = feature.loadGeometry()
    trace(ctx, lines, u, v, ratio)
    if (layer === 'water') {
      ctx.fillStyle = river ? '#ff0000' : '#000000'
      ctx.fill('evenodd')
    } else {
      if (!river && kind !== 'stream') return
      ctx.strokeStyle = '#ff0000'
      ctx.lineWidth = river ? 2.8 : 1.1
      ctx.stroke()
      for (const line of lines) {
        for (let i = 1; i < line.length; i++) {
          const a = line[i - 1],
            b = line[i]
          field.segment(u + a.x * ratio, v + a.y * ratio, u + b.x * ratio, v + b.y * ratio)
        }
      }
    }
    visible = true
  })
  return { field, visible }
}

export function drawDetail(ctx: CanvasRenderingContext2D, data: Landscape, options: Options) {
  const labels: Label[] = []
  const layers = ['place', 'mountain_peak', 'water_name', 'waterway']
  if (options.land) layers.push('landuse', 'landcover')
  if (options.streets) layers.push('transportation', 'transportation_name')
  if (data.view.zoom >= 14) layers.push('poi')
  visit(ctx, data, layers, (layer, feature, x, y, ratio) => {
    const props = feature.properties,
      kind = String(props.class)
    if (layer === 'transportation') {
      if (kind === 'rail' || kind.endsWith('_construction')) return
      const major = ['motorway', 'trunk', 'primary'].includes(kind)
      const minor = ['path', 'service', 'track'].includes(kind)
      trace(ctx, feature.loadGeometry(), x, y, ratio)
      const weight = major ? 2.3 : minor ? 0.7 : 1.15
      ctx.strokeStyle = major ? '#94572767' : '#9156254a'
      ctx.lineWidth = weight * (data.view.zoom >= 14 ? 1.65 : 1)
      ctx.stroke()
    } else if (layer.startsWith('land')) {
      const woods = kind === 'wood' || kind === 'forest'
      if (!woods && !['residential', 'industrial', 'commercial', 'retail'].includes(kind)) return
      trace(ctx, feature.loadGeometry(), x, y, ratio)
      ctx.fillStyle = woods ? '#68855280' : '#ab560945'
      ctx.fill('evenodd')
    } else {
      const name = props['name:en'] || props.name
      if (!name) return
      if (
        layer === 'poi' &&
        !['school', 'university', 'park', 'hospital', 'stadium', 'college', 'attraction'].includes(kind)
      )
        return
      if (layer === 'transportation_name' && data.view.zoom < 14) return
      if (layer === 'waterway' && kind !== 'river' && data.view.zoom < 14) return
      const points = feature.loadGeometry()[0]
      const p = points[Math.floor(points.length / 2)]
      const u = (x + p.x * ratio) * coverage - margin,
        v = (y + p.y * ratio) * coverage - margin
      if (u > -margin && u < 1 + margin && v > -margin && v < 1 + margin)
        labels.push({
          name: String(name),
          u,
          v,
          town: layer === 'place' && ['city', 'town', 'village'].includes(kind),
          kind:
            layer === 'mountain_peak'
              ? 'peaks'
              : layer.startsWith('water')
                ? 'water'
                : layer === 'transportation_name'
                  ? 'streets'
                  : 'places',
        })
    }
  })
  const priority = (label: Label) =>
    (label.town ? -1 : label.kind === 'streets' ? 2 : label.kind === 'water' ? 0 : 0.5) +
    (label.u - 0.5) ** 2 +
    (label.v - 0.5) ** 2
  return labels.sort((a, b) => priority(a) - priority(b))
}
