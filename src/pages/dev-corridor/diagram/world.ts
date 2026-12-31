import { VectorTile } from '@mapbox/vector-tile'
import Pbf from 'pbf'
import { intersection, union } from 'polygon-clipping'
import { pointInRings } from '@/lib/geo/pointInRing'
import { clipPath } from './clip'
import { gunzipSync } from 'fflate'
import {
  demTileCoordinates,
  demTileRange,
  demTileUrl,
  lngLatToWorldPixel,
  worldPixelToLngLat,
  loadElevationGrid,
} from '@pgmaps/geo-toolkit/terrain'
import { basemapVersion, planet } from '@/lib/fieldNotes/streetTiles'
import { SATELLITE_SOURCE } from '@/lib/geo/satellite'
import type { FetchFn } from '@/lib/state/services'
import type { XY, Outline } from '../city/sceneData'
import { emptyContext, geographic, localPoint, meets, siteBounds, usage, type Building, type Context } from './site'
import type { Site } from './model'

export interface Area {
  site: Site
  radius: number
}
export const MAX_SITE_TILES = 16
export const MAX_IMAGE_TILES = 36
const concurrency = 3

/** A fixed sheet for a chosen study area. Moving the camera or the time slider makes no requests. */
async function readTiles<T>(
  url: string,
  area: Area,
  zoom: number,
  cap: number,
  ask: FetchFn,
  signal: AbortSignal,
  decode: (bytes: Uint8Array, x: number, y: number) => Promise<T>,
) {
  const range = demTileRange(siteBounds(area.site, area.radius), zoom)
  if (range.tileCount > cap) throw Error('This area needs too many tiles. Reduce the radius or tile zoom.')
  const cells = demTileCoordinates(range)
  const result = new Array<T>(cells.length)
  let index = 0
  async function run() {
    while (index < cells.length) {
      signal.throwIfAborted()
      const i = index++,
        { x, y } = cells[i]
      const response = await ask(demTileUrl(x, y, zoom, url), { signal, credentials: 'omit' })
      if (!response.ok) throw Error('The map provider could not supply this area (' + response.status + ').')
      const bytes = new Uint8Array(await response.arrayBuffer())
      if (bytes.byteLength > 8_000_000) throw Error('Map tile too large.')
      result[i] = await decode(bytes, x, y)
    }
  }
  await Promise.all(Array.from({ length: Math.min(cells.length, concurrency) }, run))
  return result
}

type Landmark = { at: XY; use: Building['use']; name: string }
function centre(rings: Outline): XY {
  const outer = rings[0]
  const at: XY = [0, 0]
  outer.slice(1).forEach(([a, b]) => {
    at[0] += a / (outer.length - 1)
    at[1] += b / (outer.length - 1)
  })
  return at
}

/** A buffered vector tile overlaps its neighbours. Clip in geographic coordinates before projection,
 * so the two sides agree exactly on their common edge. Points are owned by one half-open cell. */
export function readTile(
  bytes: Uint8Array,
  x: number,
  y: number,
  area: Area,
  context: Context,
  landmarks: Landmark[] = [],
) {
  const tile = new VectorTile(new Pbf(bytes[0] === 31 && bytes[1] === 139 ? gunzipSync(bytes) : bytes))
  const { site, radius } = area
  const [w, n] = worldPixelToLngLat(x * 256, y * 256, 14),
    [e, s] = worldPixelToLngLat((x + 1) * 256, (y + 1) * 256, 14)
  const box: Outline = [
    [
      [w, n],
      [e, n],
      [e, s],
      [w, s],
      [w, n],
    ],
  ]
  const point = (p: number[]) => localPoint(site, p[0], p[1])
  const pair = ([lng, lat]: number[]): XY => [lng, lat]
  const owns = ([lng, lat]: number[]) => lng >= w && lng < e && lat > s && lat <= n
  for (const key of ['building', 'transportation', 'water', 'park', 'landcover', 'landuse', 'poi']) {
    const layer = tile.layers[key]
    if (!layer) continue
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i)
      const props = f.properties
      const kind = String(props.class ?? ''),
        name = String(props.name ?? props['name:en'] ?? '').slice(0, 100)
      const category = key === 'poi' ? usage(kind + ' ' + String(props.subclass ?? '')) : 'regular'
      if (key === 'poi' && category === 'regular' && kind !== 'tree') continue
      const g = f.toGeoJSON(x, y, 14).geometry
      if (g.type === 'Point') {
        if (!owns(g.coordinates)) continue
        const at = point(g.coordinates)
        if (!meets([at], radius)) continue
        if (kind === 'tree') context.trees.push({ id: 't-' + x + '-' + y + '-' + i, at, height: null, species: 'Tree' })
        else if (category !== 'regular') landmarks.push({ at, name, use: category })
        continue
      }
      if (key === 'transportation') {
        const paths = g.type === 'MultiLineString' ? g.coordinates : g.type === 'LineString' ? [g.coordinates] : []
        for (const coords of paths)
          for (const span of clipPath(coords.map(pair), [w, s, e, n])) {
            const path = span.map(point)
            if (meets(path, radius + 10))
              context.roads.push({
                path,
                name,
                kind: /motorway|trunk|primary/.test(kind)
                  ? 'primary'
                  : /secondary|tertiary/.test(kind)
                    ? 'secondary'
                    : /rail|transit/.test(kind)
                      ? 'rail'
                      : /path|track/.test(kind)
                        ? 'trail'
                        : 'local',
              })
          }
        continue
      }
      const green = key === 'park' || /wood|grass|park|forest|garden|meadow|recreation|cemetery/.test(kind)
      if (key !== 'building' && key !== 'water' && !green) continue
      const polys = g.type === 'MultiPolygon' ? g.coordinates : g.type === 'Polygon' ? [g.coordinates] : []
      for (const coords of polys) {
        const raw = coords.map((line) => line.map(pair))
        if (!raw[0] || raw[0].length < 4 || !meets(raw[0].map(point), radius)) continue
        const cut = raw[0].every(owns) ? [raw] : intersection(raw, box)
        for (const part of cut) {
          const rings = part.map((ring) => ring.map(point))
          if (key === 'building') {
            const featureKey = String(f.id ?? x + '-' + y + '-' + i)
            const h = Number(props.render_height ?? props.height)
            context.buildings.push({
              id: 'b-' + featureKey,
              name: name || 'Building ' + featureKey,
              at: centre(rings),
              rings,
              height: h > 0 && h < 1500 ? h : null,
              use: usage(String(props.subclass ?? kind)),
            })
          } else if (key === 'water') context.water.push(rings)
          else context.parks.push(rings)
        }
      }
    }
  }
}

export function joinBuildings(buildings: Building[], places: Landmark[]) {
  const groups = new Map<string, Building[]>()
  for (const b of buildings) {
    const parts = groups.get(b.id)
    if (parts) parts.push(b)
    else groups.set(b.id, [b])
  }
  const joined: Building[] = []
  for (const [id, parts] of groups) {
    const [first, ...rest] = parts
    const outlines = rest.length ? union(first.rings, ...rest.map((part) => part.rings)) : [first.rings]
    for (const [index, rings] of outlines.entries()) {
      const hit = places.find((place) => pointInRings(place.at[0], place.at[1], rings))
      joined.push({
        ...first,
        id: index ? id + '-' + index : id,
        rings,
        at: centre(rings),
        name: hit?.name || first.name,
        use: hit?.use ?? first.use,
      })
    }
  }
  return joined
}

export async function readWorld(area: Area, ask: FetchFn, signal: AbortSignal) {
  const reply = await ask(planet, { signal, credentials: 'omit' })
  if (!reply.ok) throw Error('OpenFreeMap is unavailable (' + reply.status + '). Retry or choose a blank study.')
  const template = (await reply.json())?.tiles?.[0]
  if (!basemapVersion(template)) throw Error('The OpenFreeMap tile address is unavailable.')
  const context = emptyContext('OpenFreeMap · OpenMapTiles · © OpenStreetMap contributors')
  const tiles = await readTiles(template, area, 14, MAX_SITE_TILES, ask, signal, async (bytes, x, y) => ({
    bytes,
    x,
    y,
  }))
  const places: Landmark[] = []
  for (const { bytes, x, y } of tiles) {
    signal.throwIfAborted()
    readTile(bytes, x, y, area, context, places)
  }
  context.buildings = joinBuildings(context.buildings, places)
  if (!context.buildings.length) context.note = 'No mapped buildings were returned here. Add your own in Objects.'
  return context
}

export async function readHeights(area: Area, signal: AbortSignal) {
  const bounds = siteBounds(area.site, area.radius)
  const range = demTileRange(bounds, 12, 60)
  if (range.tileCount > MAX_SITE_TILES) throw Error('Reduce the radius to load terrain here.')
  const { grid, missingTileCount } = await loadElevationGrid({ range, signal, concurrency })
  if (missingTileCount) throw Error('Elevation coverage is incomplete. Terrain has not been applied.')
  return (at: XY) => grid.elevationAt(...geographic(area.site, at))
}

export interface Photo {
  canvas: HTMLCanvasElement
  radius: number
  zoom: number
}
export function imageZoom({ site, radius }: Area, requested: number) {
  const bounds = siteBounds(site, radius)
  if (requested) return Math.min(requested, SATELLITE_SOURCE.maxzoom)
  let zoom = SATELLITE_SOURCE.maxzoom
  while (zoom > 8 && demTileRange(bounds, zoom).tileCount > 16) zoom--
  return zoom
}
export async function satellite(area: Area, requested: number, ask: FetchFn, signal: AbortSignal): Promise<Photo> {
  const zoom = imageZoom(area, requested)
  const [w, s, e, n] = siteBounds(area.site, area.radius)
  const [x0, y0] = lngLatToWorldPixel(w, n, zoom),
    [x1, y1] = lngLatToWorldPixel(e, s, zoom)
  const canvas = document.createElement('canvas')
  canvas.width = Math.min(2048, Math.ceil(x1 - x0))
  canvas.height = Math.min(2048, Math.ceil(y1 - y0))
  const ctx = canvas.getContext('2d')!
  ctx.scale(canvas.width / (x1 - x0), canvas.height / (y1 - y0))
  ctx.translate(-x0, -y0)
  await readTiles(SATELLITE_SOURCE.tiles[0], area, zoom, MAX_IMAGE_TILES, ask, signal, async (bytes, x, y) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(bytes)]))
    try {
      ctx.drawImage(bitmap, x * 256, y * 256, 256, 256)
    } finally {
      bitmap.close()
    }
  })
  return { canvas, zoom, radius: area.radius }
}
