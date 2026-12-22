import { useEffect, useState } from 'react'
import {
  DEM_TILE_SIZE,
  demResolutionMeters,
  demTileRange,
  lngLatToWorldPixel,
  loadElevationGrid,
  worldPixelToLngLat,
} from '@pgmaps/geo-toolkit/terrain'
import { gridContours } from '@/lib/mapSheet/contours'
import { hornSlope, wetnessIndex } from '@/lib/watershed/wetness'
import type { Point, TwinSite } from './model'
import { slopeSafety } from './models'
import type { GroundTab } from './store'

/** The site's ground on a Web Mercator pixel grid, cut to its boundary. */
export interface Ground {
  width: number
  height: number
  zoom: number
  /** World pixel of the top-left cell's corner. */
  left: number
  top: number
  cellM: number
  elevation: Float64Array
  /** Degrees. */
  slope: Float64Array
  /** How much wetter than the site's middle a cell runs, in standard deviations. */
  wetness: Float64Array
  inside: Uint8Array
  corners: [Point, Point, Point, Point]
  contours: GeoJSON.FeatureCollection
  interval: number
}

function insideMask(ring: readonly (readonly [number, number])[], width: number, height: number) {
  const mask = new Uint8Array(width * height)
  for (let row = 0; row < height; row++) {
    const y = row + 0.5
    const cuts: number[] = []
    for (let i = 1; i < ring.length; i++) {
      const [[x1, y1], [x2, y2]] = [ring[i - 1], ring[i]]
      if (y1 > y !== y2 > y) cuts.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1))
    }
    cuts.sort((a, b) => a - b)
    for (let i = 0; i + 1 < cuts.length; i += 2)
      for (let col = Math.max(0, Math.ceil(cuts[i] - 0.5)); col < Math.min(width, cuts[i + 1] - 0.5); col++)
        mask[row * width + col] = 1
  }
  return mask
}

async function load(site: TwinSite): Promise<Ground> {
  const [lngs, lats] = [site.aoi.map((point) => point[0]), site.aoi.map((point) => point[1])]
  const bounds: [number, number, number, number] = [
    Math.min(...lngs),
    Math.min(...lats),
    Math.max(...lngs),
    Math.max(...lats),
  ]
  // Fine enough for a hillside, coarse enough to route water over a whole valley at once.
  const zoom = bounds[2] - bounds[0] < 0.25 && bounds[3] - bounds[1] < 0.15 ? 12 : 11
  const { grid } = await loadElevationGrid({ range: demTileRange(bounds, zoom, 0) })
  const [x0, y0] = lngLatToWorldPixel(bounds[0], bounds[3], zoom).map(Math.floor)
  const [x1, y1] = lngLatToWorldPixel(bounds[2], bounds[1], zoom).map(Math.ceil)
  const [width, height] = [x1 - x0, y1 - y0]
  const cellM = demResolutionMeters((bounds[1] + bounds[3]) / 2, zoom)
  const elevation = new Float64Array(width * height)
  const scale = DEM_TILE_SIZE * 2 ** zoom
  for (let row = 0; row < height; row++)
    for (let col = 0; col < width; col++)
      elevation[row * width + col] = grid.elevationAtMercator((x0 + col + 0.5) / scale, (y0 + row + 0.5) / scale)
  const surface = { origin: [0, 0] as [number, number], cellM, width, height, values: elevation }
  const slope = hornSlope(surface).map((grade) => (Math.atan(grade) * 180) / Math.PI)
  const { twi } = wetnessIndex(surface)
  const inside = insideMask(
    site.aoi.map(([lng, lat]) => {
      const [x, y] = lngLatToWorldPixel(lng, lat, zoom)
      return [x - x0, y - y0]
    }),
    width,
    height,
  )
  let [sum, squares, count] = [0, 0, 0]
  twi.forEach((value, i) => {
    if (!inside[i] || !Number.isFinite(value)) return
    sum += value
    squares += value * value
    count += 1
  })
  const mean = sum / count
  const spread = Math.sqrt(squares / count - mean * mean) || 1
  const place = (x: number, y: number) => worldPixelToLngLat(x0 + x, y0 + y, zoom) as Point
  const heights = elevation.filter((value, i) => inside[i] && Number.isFinite(value))
  const relief =
    heights.reduce((high, value) => Math.max(high, value), -9999) -
    heights.reduce((low, value) => Math.min(low, value), 9999)
  const cut = gridContours({ width, height, values: elevation }, relief > 900 ? 100 : relief > 300 ? 50 : 20, 5)
  const features: GeoJSON.Feature[] = cut.levels.map(({ level, index, lines }) => {
    const parts: Point[][] = []
    for (const line of lines) {
      let run: Point[] = []
      line.forEach(([col, row], i) => {
        const lit = inside[Math.min(height - 1, Math.round(row)) * width + Math.min(width - 1, Math.round(col))]
        if (lit) {
          if (i % 2 === 0 || i === line.length - 1) run.push(place(col + 0.5, row + 0.5))
        } else if (run.length) {
          parts.push(run)
          run = []
        }
      })
      parts.push(run)
    }
    return {
      type: 'Feature',
      properties: { level, index },
      geometry: { type: 'MultiLineString', coordinates: parts.filter((part) => part.length > 3) },
    }
  })
  return {
    width,
    height,
    zoom,
    left: x0,
    top: y0,
    cellM,
    elevation,
    slope,
    wetness: twi.map((value) => (value - mean) / spread),
    inside,
    corners: [place(0, 0), place(width, 0), place(width, height), place(0, height)],
    contours: { type: 'FeatureCollection', features },
    interval: cut.interval,
  }
}

const loads = new Map<string, Promise<Ground>>()
export function useGround(site: TwinSite): { ground: Ground | null; failed: boolean } {
  const [state, setState] = useState<{ id: string; ground: Ground | null; failed: boolean }>({
    id: '',
    ground: null,
    failed: false,
  })
  useEffect(() => {
    let live = true
    // The two Shelley replays share their ground.
    const key = site.aoi.flat().join()
    let request = loads.get(key)
    if (!request) {
      request = load(site)
      loads.set(key, request)
      request.catch(() => loads.delete(key))
    }
    request.then(
      (ground) => live && setState({ id: site.id, ground, failed: false }),
      () => live && setState({ id: site.id, ground: null, failed: true }),
    )
    return () => {
      live = false
    }
  }, [site])
  return state.id === site.id ? state : { ground: null, failed: false }
}

export function cellAt(ground: Ground, [lng, lat]: readonly [number, number]): number | null {
  const [x, y] = lngLatToWorldPixel(lng, lat, ground.zoom)
  const [col, row] = [Math.floor(x - ground.left), Math.floor(y - ground.top)]
  return col < 0 || row < 0 || col >= ground.width || row >= ground.height ? null : row * ground.width + col
}

/** Water in a cell's soil: the site's figure, more in hollows and less on spurs. */
export const cellWater = (ground: Ground, i: number, water: number) =>
  Math.min(1, Math.max(0.05, water + 0.14 * ground.wetness[i]))

export const groundValue = (ground: Ground, i: number, tab: GroundTab, water: number): number =>
  tab === 'slope'
    ? ground.slope[i]
    : tab === 'water'
      ? cellWater(ground, i, water) * 100
      : slopeSafety(ground.slope[i], cellWater(ground, i, water))

/** Classes of each view, worst first. */
export const classes: Record<GroundTab, { limit: number; label: string; color: string; note?: string }[]> = {
  stability: [
    { limit: 1, label: 'Under 1.0', color: '#ff5a4d', note: 'Act' },
    { limit: 1.3, label: '1.0 to 1.3', color: '#f3b04c', note: 'Watch' },
    { limit: 2, label: '1.3 to 2.0', color: '#8c8468' },
    { limit: Infinity, label: 'Over 2.0', color: '#3c4a4a' },
  ],
  water: [
    { limit: 35, label: 'Under 35%', color: '#23323f' },
    { limit: 60, label: '35 to 60%', color: '#2f5f86' },
    { limit: 85, label: '60 to 85%', color: '#4f97cf', note: 'Watch' },
    { limit: Infinity, label: 'Over 85%', color: '#b8defc', note: 'Act' },
  ],
  slope: [
    { limit: 10, label: 'Under 10°', color: '#2b3331' },
    { limit: 20, label: '10 to 20°', color: '#5d6250' },
    { limit: 30, label: '20 to 30°', color: '#b08a4b', note: 'Watch' },
    { limit: Infinity, label: 'Over 30°', color: '#f3b04c', note: 'Act' },
  ],
}
export const classOf = (tab: GroundTab, value: number) => {
  const list = classes[tab]
  return Math.min(
    list.length - 1,
    list.findIndex((item) => value < item.limit),
  )
}

export function paintGround(canvas: HTMLCanvasElement, ground: Ground, tab: GroundTab, water: number): number[] {
  canvas.width = ground.width
  canvas.height = ground.height
  const context = canvas.getContext('2d')!
  const image = context.createImageData(ground.width, ground.height)
  const colors = classes[tab].map(({ color }) => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)))
  const counts = classes[tab].map(() => 0)
  let total = 0
  for (let i = 0; i < ground.inside.length; i++) {
    if (!ground.inside[i] || !Number.isFinite(ground.slope[i])) continue
    const index = classOf(tab, groundValue(ground, i, tab, water))
    counts[index] += 1
    total += 1
    const [r, g, b] = colors[index]
    image.data.set([r, g, b, 255], i * 4)
  }
  context.putImageData(image, 0, 0)
  return counts.map((count) => count / (total || 1))
}
