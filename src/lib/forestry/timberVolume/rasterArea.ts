/**
 * A volume raster over an area: an imported m³/ha GeoTIFF (NTEMS gross stem volume, a licensee's
 * LiDAR volume surface), or a biomass raster turned into stem volume on stated factors. Read as cells
 * on the raster's own grid (`src/lib/rasterSources`), a cell counted when its centre is inside the
 * area, its value × its ground area summed. A cell with no data is missing, never zero. DOM and
 * network free.
 */
import { area, SQ_M_PER_HA, toAlbers, type Shape } from '@/lib/geo/albersOverlay'
import { clipMask, windowCellOf, windowCellSizeM, type RasterWindow } from '@/lib/rasterSources/window'
import type { VolumeEstimate, VolumeEvidence, VolumeQuantity } from './types'

export interface RasterVolumeOptions {
  methodId: string
  label: string
  quantity: VolumeQuantity
  definition: string
  evidence: VolumeEvidence
  source: string
  dates?: string[]
  /** m³/ha a cell = value × scale (1 for an m³/ha raster; stem fraction ÷ wood density for biomass). */
  scale?: number
  /** Values meaning no data beside the file's own. */
  nodata?: readonly number[]
}

/**
 * Each window's cells inside the area, with their ground area in hectares. Where windows overlap (two
 * brought tiles sharing an edge strip), a cell centre already counted is skipped, so no ground counts
 * twice.
 */
export function* cellsInside(windows: readonly RasterWindow[], shape: Shape) {
  const seen = new Set<string>()
  const lat = (() => {
    const ring = shape.type === 'Polygon' ? shape.coordinates[0] : shape.coordinates[0][0]
    return ring.reduce((sum, [, y]) => sum + y, 0) / ring.length
  })()
  for (const window of windows) {
    const size = windowCellSizeM(window, lat)
    const cellHa = (size[0] * size[1]) / SQ_M_PER_HA
    const mask = clipMask(
      { width: window.width, height: window.height, cellOf: windowCellOf(window), cellSizeM: size },
      shape,
    )
    for (let i = 0; i < mask.length; i++) {
      if (!mask[i]) continue
      if (windows.length > 1) {
        const x = window.corner[0] + ((i % window.width) + 0.5) * window.cell[0]
        const y = window.corner[1] + (Math.floor(i / window.width) + 0.5) * window.cell[1]
        // A hundredth of a cell: the same centre on two windows of one grid, never two neighbours.
        const step = Math.abs(window.cell[0]) / 100
        const key = `${window.epsg}:${Math.round(x / step)}:${Math.round(y / step)}`
        if (seen.has(key)) continue
        seen.add(key)
      }
      yield { window, index: i, cellHa, value: window.data[i] }
    }
  }
}

const valid = (value: number, fileNodata: number | null, nodata: readonly number[]) =>
  Number.isFinite(value) && value >= 0 && value !== fileNodata && !nodata.includes(value)

export function rasterEstimate(
  windows: readonly RasterWindow[],
  shape: Shape,
  options: RasterVolumeOptions,
): VolumeEstimate {
  const scale = options.scale ?? 1
  const nodata = options.nodata ?? []
  let totalM3 = 0,
    supportedHa = 0,
    countedHa = 0
  for (const cell of cellsInside(windows, shape)) {
    countedHa += cell.cellHa
    if (!valid(cell.value, cell.window.nodata, nodata)) continue
    totalM3 += cell.value * scale * cell.cellHa
    supportedHa += cell.cellHa
  }
  const areaHa = area(toAlbers(shape)) / SQ_M_PER_HA
  // Cells are counted by their centres, so along a ragged edge they can add up to more ground than the
  // polygon has. Then every cell stands for its share of the polygon: the density is unchanged and the
  // support never passes the area. Fewer counted cells stay as they are: that may be ground the
  // raster does not reach, reported as missing.
  if (countedHa > areaHa && countedHa > 0) {
    const share = areaHa / countedHa
    totalM3 *= share
    supportedHa *= share
  }
  const missingHa = Math.max(0, areaHa - supportedHa)
  return {
    methodId: options.methodId,
    label: options.label,
    quantity: options.quantity,
    definition: options.definition,
    evidence: options.evidence,
    totalM3: supportedHa > 0 ? totalM3 : null,
    supportedHa,
    areaHa,
    missingHa,
    excluded: [],
    partial: [
      `Counted by cell centre on the raster's own grid (${windows.length} window${windows.length === 1 ? '' : 's'}).`,
    ],
    dates: options.dates ?? [],
    source: options.source,
  }
}

/**
 * A biomass raster (Mg/ha) as stem volume: m³/ha = biomass × stem fraction ÷ basic wood density. A
 * scenario: the fraction and the density are the person's to set, and branches, bark, species and
 * utilization are not resolved by it.
 */
export function biomassToVolumeScale(stemFraction: number, woodDensityMgM3: number) {
  if (!(stemFraction > 0 && stemFraction <= 1)) throw Error('The stem fraction must be between 0 and 1.')
  if (!(woodDensityMgM3 > 0.1 && woodDensityMgM3 < 1.2)) throw Error('Wood density must be between 0.1 and 1.2 Mg/m³.')
  return stemFraction / woodDensityMgM3
}

/** Stated defaults for the biomass scenario: interior BC conifers, edited by the person. */
export const BIOMASS_SCENARIO_DEFAULTS = { stemFraction: 0.7, woodDensityMgM3: 0.4 } as const

/** A raster's m³/ha at a lon/lat (value × scale), or null off the windows or on no data. */
export function rasterValueAt(
  windows: readonly RasterWindow[],
  [lon, lat]: [number, number],
  { scale = 1, nodata = [] }: { scale?: number; nodata?: readonly number[] } = {},
): number | null {
  for (const w of windows) {
    const [cx, cy] = windowCellOf(w)(lon, lat)
    const c = Math.floor(cx),
      r = Math.floor(cy)
    if (c < 0 || r < 0 || c >= w.width || r >= w.height) continue
    const v = w.data[r * w.width + c]
    return valid(v, w.nodata, nodata) ? v * scale : null
  }
  return null
}
