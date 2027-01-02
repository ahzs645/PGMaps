import type { FeatureCollection, Polygon } from 'geojson'
import { featureCollectionBounds } from '@pgmaps/geo-toolkit/calculations'
import { aggregatePointGrid } from '@pgmaps/geo-toolkit/grids'
import { numericDomain, resolveContinuousScale } from '@pgmaps/geo-toolkit/scales'
import { geographic } from '../../../imports/coordinates'
import { NAZKO, type Cloud } from '../../cloud'
import { surfaceValues } from '../../sceneData'
import { TILE_SIZE_M, tileSide } from '../../tileMetrics'
import { isSquare, PLOTS } from '../../usePlot'
import { isRevelstoke, type SurveyId } from '../related/surveys'

export type Point = [number, number]
type Box = [number, number, number, number]
export interface Site {
  bounds: Box
  crs: number
  title: string
  tiles?: { id: number; bounds: Box }[]
  pointBounds?: Box
  detail?: number
}

/** A projected CRS alone is never consent to send a local file's position to a basemap service. */
export function publicPlot(cloud: Cloud) {
  if (cloud.local) return false
  if (isRevelstoke(cloud.id)) return cloud.crs === 26911
  if (cloud.id === NAZKO) return cloud.crs === 3005
  return cloud.crs === 3157 && (PLOTS.includes(cloud.id) || isSquare(cloud.id))
}

export function hasTerrain(cloud: Cloud) {
  return publicPlot(cloud) && cloud.crs === 3157 && cloud.ids.length > 0 && cloud.elevation?.length === cloud.ids.length
}

/** Separate Potree position attribute bounds for each flight. These are not survey control points. */
export function revelstokeSite(id: SurveyId): Site {
  return {
    bounds:
      id === '3792'
        ? [402050.068225, 5693542.6374, 402129.036525, 5693621.6057]
        : [402050.06829897163, 5693542.637434993, 402129.03659897164, 5693621.605734993],
    crs: 26911,
    title: 'Viewer point extent',
  }
}

export function siteOf(cloud: Cloud): Site {
  const [x, y] = cloud.origin
  const crs = cloud.crs
  // A LAS file can be rectangular or cropped. The viewer's square camera frame is not a footprint.
  if (cloud.local || cloud.id === 'local') {
    const p = cloud.positions
    let west = Infinity,
      east = -Infinity,
      south = Infinity,
      north = -Infinity
    for (let i = 0; i < p.length; i += 3) {
      west = Math.min(west, p[i])
      east = Math.max(east, p[i])
      south = Math.min(south, p[i + 1])
      north = Math.max(north, p[i + 1])
    }
    if (Number.isFinite(west + east + north + south)) {
      return { crs, title: 'Sample extent', bounds: [x + west, y + south, x + east, y + north] }
    }
  }
  const site: Site = isRevelstoke(cloud.id)
    ? revelstokeSite(cloud.id)
    : {
        bounds: [x, y, x + cloud.size, y + cloud.size],
        crs,
        title: cloud.id === NAZKO ? 'Plot grid' : isSquare(cloud.id) ? 'Survey square' : 'Inventory footprint',
      }
  if (cloud.id === NAZKO) site.detail = cloud.detailTile
  if (cloud.tiles?.length && (cloud.id === NAZKO || isRevelstoke(cloud.id))) {
    const side = tileSide(cloud.tiles)
    site.tiles = cloud.tiles.map(({ fm: { tile_id: id, tile_xmin: e, tile_ymin: n } }) => ({
      id,
      bounds: [e, n, e + TILE_SIZE_M, n + TILE_SIZE_M],
    }))
    // Structural grids and the point storage frame have independent origins on the two flights.
    if (isRevelstoke(cloud.id)) {
      site.title = `Structural grid · ${side} × ${side}`
      site.pointBounds = site.bounds
    }
    const west = Math.min(...site.tiles.map((tile) => tile.bounds[0]))
    const south = Math.min(...site.tiles.map((tile) => tile.bounds[1]))
    site.bounds = [west, south, west + side * TILE_SIZE_M, south + side * TILE_SIZE_M]
  }
  return site
}

export function centre([west, south, east, north]: Box): Point {
  return [(west + east) / 2, (south + north) / 2]
}

export function lonLat(at: Point, crs: number): Point | null {
  try {
    return geographic(at, 'EPSG:' + crs) as Point
  } catch {
    return null
  }
}

/** Reproject each corner independently. An axis-aligned longitude/latitude box skews the grid. */
export function geographicSite(site: Site) {
  const collection: FeatureCollection<Polygon, { id: number }> = { type: 'FeatureCollection', features: [] }
  for (const {
    id,
    bounds: [w, s, e, n],
  } of site.tiles?.length ? site.tiles : [{ id: 0, bounds: site.bounds }]) {
    if (!(e > w && n > s)) return null
    const ring: Point[] = []
    for (const pos of [
      [w, s],
      [e, s],
      [e, n],
      [w, n],
      [w, s],
    ] as Point[]) {
      const ll = lonLat(pos, site.crs)
      if (!ll) return null
      ring.push(ll)
    }
    collection.features.push({
      type: 'Feature',
      id,
      properties: { id },
      geometry: { type: 'Polygon', coordinates: [ring] },
    })
  }
  const bounds = featureCollectionBounds(collection)
  return bounds ? { bounds, collection } : null
}

export function coordinateText([lon, lat]: Point) {
  return (
    Math.abs(lat).toFixed(5) +
    '° ' +
    (lat < 0 ? 'S' : 'N') +
    ', ' +
    Math.abs(lon).toFixed(5) +
    '° ' +
    (lon < 0 ? 'W' : 'E')
  )
}

/** This thumbnail uses all loaded points, before filtering. Empty cells remain transparent. */
export function sampledSurface(cloud: Cloud, terrain = false) {
  if (!cloud.positions.length || (terrain && !hasTerrain(cloud))) return null
  const step = terrain ? 1 : Math.max(1, cloud.size) / 96
  const grid = aggregatePointGrid(cloud.positions, { dimensions: 2, origin: [0, 0, 0], size: step })
  const values = terrain
    ? surfaceValues(
        grid,
        'terrain',
        cloud,
        Uint32Array.from(cloud.ids, (_, index) => index),
      )
    : grid.maxZ
  const domain = numericDomain(values)
  if (!domain) return null
  const colors = terrain
    ? ['#103754', '#457563', '#aebf83', '#ceb381', '#f9eac7']
    : ['#163754', '#1d6975', '#238a73', '#84c077', '#f5e591']
  const scale = resolveContinuousScale({ domain, colors })
  // A path per colour, avoiding a React node per cell in the overview sidebar.
  const paths = new Map<string, string>()
  for (let i = 0; i < values.length; i++) {
    if (!Number.isFinite(values[i])) continue
    const x = Math.floor(grid.centers[i * 3] / step),
      y = Math.floor(grid.centers[i * 3 + 1] / step)
    const color = scale.colorForValue(values[i])
    paths.set(color, (paths.get(color) ?? '') + 'M' + x + ' ' + y + 'h1v1h-1z')
  }
  const label = terrain ? 'Ground elevation' : cloud.local?.normalized === false ? 'Relative Z' : 'Top height'
  return { paths, step, origin: cloud.origin, scale, label }
}

export type Surface = ReturnType<typeof sampledSurface>
