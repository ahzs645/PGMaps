import { metersPerDegree } from '@pgmaps/geo-toolkit/calculations'
import type { ElevationSource } from '@pgmaps/geo-toolkit/grids'
import { loadModel } from '../../dev-flatten/routing'
import { LIDAR_SOURCE_SHA256, roadProjection } from '../../dev-forestry-roads/terrain'
import { gridFromPoints, type RasterOptions } from '../../dev-forestry-roads/tinSurface'
import { sampleBilinear } from '../../dev-forestry-roads/surfaceGrid'
import type { ForestData } from '../../dev-lidar/forestry'
import forestUrl from '../../dev-lidar/forestry.generated.json?url'
import type { BBox } from '../types'
import { SOURCE_LABELS, type Surface } from './sources'

/** Both sampled sources use the road design triangulator and its strict missing-cell sampler. */
function interpolate(
  points: [number, number, number][],
  project: (lon: number, lat: number) => number[],
  options: RasterOptions,
): { source: ElevationSource; cellM: number } {
  const { grid } = gridFromPoints(
    {
      x: Float64Array.from(points, (p) => p[0]),
      y: Float64Array.from(points, (p) => p[1]),
      z: Float64Array.from(points, (p) => p[2]),
    },
    [],
    { maxCells: 262144, ...options },
  )
  const surface = { ...grid, values: Float64Array.from(grid.values, (v) => v ?? NaN) }
  return {
    cellM: grid.cellM,
    source: {
      elevationAt(lon, lat) {
        const [x, y] = project(lon, lat)
        return sampleBilinear(surface, x, y)
      },
    },
  }
}

type ForestPlots = ForestData & { crs: string; plot_size_m: number }

/** The bundled plot medians use supported bare-earth cells after the forestry roof mask.
 * Only neighbouring plot centres may form a triangle. The fine working lattice
 * samples those planes for display and never changes the reported plot spacing. */
export function interpolatePlots(data: ForestPlots): Surface {
  if (
    data.schema_version !== 1 ||
    data.source_sha256 !== LIDAR_SOURCE_SHA256 ||
    data.crs !== 'EPSG:3157' ||
    data.plot_size_m !== 50 ||
    !data.plots?.features?.length
  )
    throw Error('Unexpected UNBC plot source or projection.')
  const points: [number, number, number][] = []
  for (const { properties: p } of data.plots.features) {
    const [x, y] = p.centre_utm
    if (p.sampled_m2 > 0 && Number.isFinite(x + y) && Number.isFinite(p.ground_m)) points.push([x, y, p.ground_m])
  }
  if (points.length < 3) throw Error('Too few supported ground plots.')
  const projection = roadProjection(3157)
  const { source } = interpolate(points, (lon, lat) => projection.forward([lon, lat]), {
    cellM: 5,
    maxEdgeM: data.plot_size_m * Math.SQRT2,
  })
  return {
    kind: 'plots',
    name: SOURCE_LABELS.plots,
    datum: 'CGVD2013',
    spacing: data.plot_size_m,
    source,
    warning:
      'Interpolated from the median ground height in each 50 m LiDAR plot. Roofs and unsupported cells were excluded. Local grades are approximate.',
  }
}

export async function plotSurface(signal: AbortSignal) {
  const response = await fetch(forestUrl, { signal })
  if (!response.ok) throw Error('Could not load the local UNBC plot data.')
  const data = await response.json()
  signal.throwIfAborted()
  return interpolatePlots(data)
}

/** Local, approximate ground metres for a short-range terrain preview. */
export async function streetSurface(bounds: BBox, signal: AbortSignal): Promise<Surface> {
  signal.throwIfAborted()
  const { graph } = await loadModel(false, 'pg')
  signal.throwIfAborted()
  const [w, s, e, n] = bounds
  const scale = metersPerDegree((s + n) / 2)
  const project = (lon: number, lat: number) => [(lon - w) * scale.lng, (lat - s) * scale.lat]
  const [width, height] = project(e, n)
  // Do not span large unmapped gaps or extrapolate over the edge of the street graph.
  const maxEdgeM = 250
  const points: [number, number, number][] = []
  for (let i = 0; i < graph.n; i++) {
    const [east, north] = project(graph.nodeLon(i), graph.nodeLat(i))
    if (east < -maxEdgeM || east > width + maxEdgeM || north < -maxEdgeM || north > height + maxEdgeM) continue
    const heightM = graph.nodeZ(i)
    if (Number.isFinite(heightM)) points.push([east, north, heightM])
  }
  if (points.length < 3)
    throw Error('Too few nearby street elevations. Try a site within Prince George or use regional terrain.')
  const { source, cellM } = interpolate(points, project, {
    cellM: 10,
    maxEdgeM,
    bounds: [-10, -10, width + 10, height + 10],
  })
  return {
    kind: 'streets',
    name: 'Flatten PG · OSM street nodes & AWS Terrain Tiles',
    source,
    spacing: cellM,
    datum: 'Street estimates, vertical datum unverified',
    warning: `Interpolated from ${points.length} nearby street nodes. Triangles spanning more than ${maxEdgeM} m are excluded. Grid spacing describes the interpolation only.`,
  }
}
