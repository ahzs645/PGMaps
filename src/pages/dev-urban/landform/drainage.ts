import {
  OUTLET,
  delineateCatchment,
  delineateWatersheds,
  drainageCellCentre,
  drainageCellIndexAt,
  extractStreams,
  fillDepressions,
  flowAccumulation,
  flowDirections,
  type DrainageSurface,
  type TerrainDisplay,
} from '@pgmaps/geo-toolkit/grids'
import { formatArea, formatMeasure } from '@/lib/format'
import type { LngLat } from '../types'
import type { Surface } from './sources'

export function flowArea(m2: number) {
  if (m2 === 0) return '0 m²'
  if (m2 < 0.01) return '<0.01 m²'
  return m2 < 10 ? formatMeasure(m2, 'm²', { maximumFractionDigits: 2 }) : formatArea(m2)
}

/**
 * Flow traced on finer cells than the source was measured on runs straight down its interpolation.
 * Empty when the source is at least about as fine as the preview.
 */
export function coarseFlowNote({ kind, spacing }: Pick<Surface, 'kind' | 'spacing'>, cellM: number) {
  if (kind === 'demo') return 'This hillside is synthetic, so its flow paths describe no real ground.'
  if (spacing === null || spacing <= cellM * 2) return ''
  const source = formatMeasure(spacing, 'm', { maximumFractionDigits: 0 })
  const cell = formatMeasure(cellM, 'm', { maximumFractionDigits: 1 })
  return `The ground is known every ${source} and flow is traced every ${cell}. Straight paths follow the interpolation between measurements, not real channels. Use a finer source to read drainage.`
}

/** Preserve the preview's *two* ground spacings. Its north-west corner is (0, 0) locally. */
export function previewGrid(display: TerrainDisplay) {
  const { dx, dy, width, height, values } = display.grid
  const [[west, north], , [east, south]] = display.coordinates
  const grid: DrainageSurface = {
    values,
    width,
    height,
    cellM: dx,
    cellHeightM: dy,
    origin: [dx / 2, -dy / 2],
  }
  const toLonLat = ([x, y]: LngLat): LngLat => [
    west + (x / (width * dx)) * (east - west),
    north + (y / (height * dy)) * (north - south),
  ]
  const toGrid = ([lng, lat]: LngLat): LngLat => [
    ((lng - west) / (east - west)) * width * dx,
    ((lat - north) / (north - south)) * height * dy,
  ]
  const indexAt = (coordinate: LngLat) => drainageCellIndexAt(grid, ...toGrid(coordinate))
  return { grid, toLonLat, toGrid, indexAt }
}

export function routePreview(display: TerrainDisplay) {
  const { grid, toLonLat, toGrid, indexAt } = previewGrid(display)
  const { dx, dy } = display.grid
  const directions = flowDirections(fillDepressions(grid).filled)
  const area = flowAccumulation(directions, grid)
  const totalM2 = display.coveredCells * dx * dy
  const upstreamAt = (coordinate: LngLat) => area[indexAt(coordinate)] || null
  return { grid, toLonLat, toGrid, directions, area, totalM2, upstreamAt }
}
export type PreviewFlow = ReturnType<typeof routePreview>

/** Retain exact terminal and no-data semantics. Paths start at the area cutoff. */
export function flowNetwork(flow: PreviewFlow, percent: number, withBasins: boolean) {
  const { grid, directions, area, totalM2, toLonLat } = flow
  const thresholdM2 = (totalM2 * percent) / 100
  const streams = extractStreams(area, directions, grid, toLonLat, { thresholdM2, minLengthM: 0, idPrefix: 'path' })
  const outlets: GeoJSON.FeatureCollection<GeoJSON.Point> = { type: 'FeatureCollection', features: [] }
  for (let i = 0; i < directions.length; i++) {
    if (directions[i] !== OUTLET || area[i] < thresholdM2) continue
    const coordinate = toLonLat(drainageCellCentre(grid, i))
    outlets.features.push({
      type: 'Feature',
      properties: { id: `outlet-${i}`, role: 'outlet', areaHa: area[i] / 10000 },
      geometry: { type: 'Point', coordinates: coordinate },
    })
  }
  const basins = withBasins
    ? delineateWatersheds(grid, directions, toLonLat, { minAreaHa: thresholdM2 / 10000, surface: 'existing' })
    : null
  return { thresholdM2, streams, outlets, basins }
}

export function traceCatchment(flow: PreviewFlow, coordinate: LngLat, snapRadiusM: number) {
  const { grid, directions, area, toGrid, toLonLat } = flow
  const result = delineateCatchment(
    grid,
    directions,
    area,
    { coordinate, snapRadiusM, surface: 'existing' },
    toGrid,
    toLonLat,
  )
  const point: GeoJSON.Feature<GeoJSON.Point> = {
    type: 'Feature',
    properties: {
      id: 'pour-point',
      role: 'pour-point',
      requested: result.requestedCoordinate,
      snapRadiusM,
      snappedDistanceM: result.snappedDistanceM,
      areaHa: result.feature.properties.areaHa,
    },
    geometry: { type: 'Point', coordinates: result.snappedCoordinate },
  }
  return { result, point }
}

export type FlowNetwork = ReturnType<typeof flowNetwork>
export type TracedCatchment = ReturnType<typeof traceCatchment>

export function drainageGeoJson(
  surface: Surface,
  flow: PreviewFlow,
  network: FlowNetwork,
  selected: TracedCatchment | null,
) {
  const { grid, totalM2 } = flow
  const metadata = {
    source_name: surface.name,
    source_grid_m: surface.spacing,
    vertical_reference: surface.datum,
    preview_width_m: grid.cellM,
    preview_height_m: grid.cellHeightM,
    supported_area_m2: totalM2,
    threshold_m2: network.thresholdM2,
    model: 'D8 on filled preview cells',
    extent_limit: 'The study boundary and missing terrain can truncate upstream areas.',
  }
  const features: GeoJSON.Feature[] = [
    ...network.streams.features,
    ...network.outlets.features,
    ...(network.basins?.features ?? []),
    ...(selected ? [selected.result.feature, selected.point] : []),
  ]
  return JSON.stringify({
    type: 'FeatureCollection',
    features: features.map((feature) => ({
      ...feature,
      properties: {
        role: 'flow-path',
        ...feature.properties,
        ...metadata,
        surface: surface.kind === 'demo' ? 'synthetic' : 'preview',
      },
    })),
  })
}
