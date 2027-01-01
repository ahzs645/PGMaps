import { aggregatePointGrid } from '@pgmaps/geo-toolkit/grids'
import { numericDomain } from '@pgmaps/geo-toolkit/scales'
import type { RasterLayer } from '../../imports/types'
import { NAZKO, type Cloud } from '../cloud'
import { surfaceValues } from '../sceneData'
import type { TileMetric } from '../tileMetrics'
import type { Ramp, Range } from '../attributes'

/** One-metre pixel-is-area lattice, north row first, in the plot's projected CRS. */
export interface Frame {
  crs: string
  west: number
  north: number
  width: number
  height: number
}

interface GridFile extends Frame {
  schema: string
  resolution: number
  noData: number
  values: (number | null)[]
}

type SurveyRaster = GridFile &
  (
    | { schema: 'revelstoke-raster-v1'; dataset: 3792 | 3793; crs: 'EPSG:26911' }
    | { schema: 'nazko-raster-v1'; dataset: 3794; crs: 'EPSG:3005' }
  )

export type SurveyRasters = Partial<Record<'dtm' | 'dsm' | 'chm', SurveyRaster>>

export interface Product {
  id: string
  label: string
  reference: string
  description: string
  source: string
  values: Float64Array
  domain: Range | null
  valid: number
  metres: boolean
  ramp: Ramp
  model?: string
  tile?: { key: TileMetric; mode: 'fm' | 'sat' | 'delta'; unit: string; precision: number }
  /** Native source grid. Nazko's half-metre layers start east of the terrain grid. */
  grid?: Pick<GridFile, 'width' | 'height' | 'resolution' | 'west' | 'north'>
}

export const localRoles = {
  height: 'Normalized height (m)',
  elevation: 'Elevation (m, local datum)',
  scalar: 'Other values (colour only)',
}
export type LocalRole = keyof typeof localRoles

export function product(details: Omit<Product, 'valid' | 'domain'>): Product {
  let valid = 0
  for (const value of details.values) if (Number.isFinite(value)) valid++
  return { ...details, valid, domain: numericDomain(details.values) }
}

export function cellCentre(frame: Frame, index: number, grid?: Product['grid']): [number, number] {
  const { west, north, width } = grid ?? frame
  const step = grid?.resolution ?? 1
  return [west + ((index % width) + 0.5) * step, north - (Math.floor(index / width) + 0.5) * step]
}

/** Plot-local metre extents relative to the southwest corner of the display frame. */
export function gridBounds(frame: Frame, grid?: Product['grid']) {
  const { west, north, width, height } = grid ?? frame
  const step = grid?.resolution ?? 1
  const left = west - frame.west,
    top = frame.height + (north - frame.north)
  return { left, right: left + width * step, top, bottom: top - height * step }
}

export function plotFrame(cloud: Cloud): Frame {
  // The Nazko raster uses whole-metre grid edges. Its analysis plot origin has fractional metres.
  const [x, y] = cloud.origin
  const west = Math.floor(x),
    north = Math.ceil(y + cloud.size)
  return {
    crs: 'EPSG:' + cloud.crs,
    west,
    north,
    width: Math.ceil(x + cloud.size) - west,
    height: north - Math.floor(y),
  }
}

/** Use every available return. Empty cells retain NaN, including a missing model classification. */
export function pointProducts(cloud: Cloud) {
  const frame = plotFrame(cloud)
  const { width, height, west, north } = frame
  const blank = () => new Float64Array(width * height).fill(NaN)
  // Invert the local Y axis before binning so points on a north edge belong to the row below it.
  // Avoid converting the large CRS eastings or northings to Float32.
  const southward = cloud.positions.slice()
  const offsetX = west - cloud.origin[0],
    offsetY = cloud.origin[1] - north
  if (cloud.xy) {
    // Use full-precision local XY to assign cells before preparing the toolkit's Float32 buffer.
    // A coordinate a micrometre west of an edge can round onto the neighbouring pixel.
    for (let i = 0; i < cloud.ids.length; i++) {
      southward[3 * i] = Math.floor(cloud.xy[2 * i] - offsetX) + offsetX + 0.5
      southward[3 * i + 1] = Math.floor(-cloud.xy[2 * i + 1] - offsetY) + offsetY + 0.5
    }
  } else {
    for (let i = 1; i < southward.length; i += 3) southward[i] *= -1
  }
  const grid = aggregatePointGrid(southward, { origin: [offsetX, offsetY, 0], size: 1, dimensions: 2 })
  const counts = new Uint32Array(width * height)
  const dense = new Int32Array(grid.counts.length).fill(-1)
  let outside = grid.excluded
  for (let i = 0; i < grid.counts.length; i++) {
    const x = Math.floor(grid.centers[3 * i] - offsetX)
    const y = Math.floor(grid.centers[3 * i + 1] - offsetY)
    if (x < 0 || y < 0 || x >= width || y >= height) {
      outside += grid.counts[i]
      continue
    }
    dense[i] = y * width + x
    counts[dense[i]] = grid.counts[i]
  }
  const intoRaster = (values: ArrayLike<number>) => {
    const out = blank()
    dense.forEach((cell, i) => {
      if (cell >= 0) out[cell] = values[i]
    })
    return out
  }
  const source = cloud.source
  const reference = 'Normalized Z'
  const normalizedSurvey = !cloud.elevation && cloud.id !== NAZKO
  // Normalized surveys use the grid maximum directly. Only the inventory core
  // needs a row lookup to combine height with absolute elevation.
  const rows = cloud.elevation ? Uint32Array.from(grid.assignments, (_, i) => i) : null
  const dsm = product({
    id: normalizedSurvey ? 'height' : 'dsm',
    label: normalizedSurvey ? 'Height · maximum' : 'DSM · surface',
    ramp: 'Inferno',
    metres: true,
    source,
    reference: cloud.elevation ? 'CGVD2013' : reference,
    description: cloud.elevation
      ? 'Highest source elevation per cell from all returns in the core.'
      : 'Highest normalized return in each sampled cell, across all classes. Gaps have no measured return. The source supplies no absolute elevation datum.',
    values: intoRaster(rows ? surfaceValues(grid, 'elevation', cloud, rows) : grid.maxZ),
  })
  const dtm = rows
    ? product({
        id: 'dtm',
        label: 'DTM · terrain',
        ramp: 'Ice',
        metres: true,
        source,
        reference: 'CGVD2013',
        description:
          'Mean of elevation minus normalized height for core returns in each cell. Rounding in the source export affects this reconstruction.',
        values: intoRaster(surfaceValues(grid, 'terrain', cloud, rows)),
      })
    : null

  // An occupied vegetation cell is distinct from the highest return of any class.
  const canopies = cloud.models.flatMap(({ semantic, id, label }) => {
    if (!semantic || semantic.length !== cloud.ids.length) return []
    if (id !== 'sat' && id !== 'fm' && !(id === 'forainet' && cloud.elevation)) return []
    const values = blank()
    for (let i = 0; i < grid.assignments.length; i++) {
      const cell = dense[grid.assignments[i]]
      const vegetation =
        id === 'forainet'
          ? semantic[i] >= 2 && semantic[i] <= 4
          : id === 'fm'
            ? semantic[i] === 1 || semantic[i] === 2
            : semantic[i] === 1
      if (cell === undefined || cell < 0 || !vegetation) continue
      const z = cloud.positions[i * 3 + 2]
      if (!Number.isFinite(values[cell]) || z > values[cell]) values[cell] = z
    }
    const classes =
      id === 'fm' ? 'wood or leaf' : id === 'forainet' ? 'stem or branch' : cloud.elevation ? 'tree' : 'vegetation'
    return [
      product({
        id: 'chm',
        label: 'CHM · canopy proxy',
        ramp: 'Viridis',
        metres: true,
        source,
        reference,
        values,
        model: label,
        description: `Highest normalized ${cloud.elevation ? 'core' : 'sample'} return classified as ${classes} by ${label}. Empty cells have no matching returns. This is a model-based proxy.`,
      }),
    ]
  })
  return { frame, counts, outside, dsm, dtm, canopies }
}

function gridValues(data: GridFile, frame: Frame, step = 1) {
  if (
    data.crs !== frame.crs ||
    data.width !== frame.width ||
    data.height !== frame.height ||
    data.west !== frame.west ||
    data.north !== frame.north ||
    data.resolution !== step ||
    !Number.isFinite(data.noData) ||
    !Array.isArray(data.values) ||
    data.values.length !== frame.width * frame.height ||
    data.values.some((v) => v !== null && !Number.isFinite(v))
  )
    throw Error('The source grid does not match this plot.')
  return Float64Array.from(data.values, (v) => (v === null || v === data.noData ? NaN : v))
}

/** Captured 3Dtrees DTM for the normalized Nazko source. Do not subtract it from source Z a second time. */
export function terrainProduct(data: GridFile, frame: Frame): Product {
  if (data.schema !== 'nazko-terrain-v1' || data.crs !== 'EPSG:3005')
    throw Error('The Nazko terrain grid does not match this plot.')
  return product({
    id: 'dtm',
    label: 'DTM · ground residual',
    reference: 'Normalized Z',
    description:
      'The original 3Dtrees terrain grid fits ground to already normalized source heights. Values describe residuals around zero. The other layers retain source Z.',
    source: '3Dtrees 3794 · Nazko DTM',
    values: gridValues(data, frame),
    metres: true,
    ramp: 'Ice',
  })
}

const surveyLayers = {
  dtm: {
    id: 'dtm',
    label: 'DTM · ground residual',
    reference: 'Normalized Z',
    description:
      '3Dtrees fitted this terrain grid to ground-normalized returns. Values are ground residuals around zero. Sampled layers retain source Z.',
    ramp: 'Ice',
  },
  dsm: {
    id: 'dsm',
    label: 'DSM · source surface',
    reference: 'Normalized Z',
    description:
      '3Dtrees surface grid for a ground-normalized survey. The source supplies no absolute elevation datum.',
    ramp: 'Inferno',
  },
  chm: {
    id: 'chm-source',
    label: 'CHM · source canopy',
    reference: 'Canopy height',
    description:
      '3Dtrees canopy height grid. The separate canopy proxy uses only loaded returns and the selected classification.',
    ramp: 'Viridis',
  },
} as const

/** The sampled display frame and source raster must match without shifting or resampling. */
export function surveyProducts(rasters: SurveyRasters | undefined, id: string, frame: Frame) {
  const layers: Partial<Record<keyof SurveyRasters, Product>> = {}
  const rejected: string[] = []
  for (const key of ['dtm', 'dsm', 'chm'] as const) {
    const data = rasters?.[key]
    if (data === undefined) continue
    try {
      const nazko = id === NAZKO
      const expected = nazko ? 101 : 80
      const matchesSurvey = nazko
        ? data.schema === 'nazko-raster-v1' && data.dataset === 3794 && data.crs === 'EPSG:3005'
        : data.schema === 'revelstoke-raster-v1' &&
          (data.dataset === 3792 || data.dataset === 3793) &&
          String(data.dataset) === id &&
          data.crs === 'EPSG:26911'
      if (!matchesSurvey || frame.width !== expected || frame.height !== expected)
        throw Error('The raster belongs to a different survey.')
      // The finer grids stop 0.5 m short of the plot frame on the south edge
      // and either the west edge (Nazko) or east edge (Revelstoke).
      const { width, height, resolution, west, north } = data
      const half = key !== 'dtm'
      const side = 2 * expected - 1
      const nativeFrame = half ? { ...frame, west: frame.west + (nazko ? 0.5 : 0), width: side, height: side } : frame
      layers[key] = product({
        ...surveyLayers[key],
        source: '3Dtrees ' + data.dataset + ' · ' + key.toUpperCase(),
        metres: true,
        values: gridValues(data, nativeFrame, half ? 0.5 : 1),
        grid: { width, height, resolution, west, north },
      })
    } catch {
      rejected.push(key.toUpperCase())
    }
  }
  const warning = rejected.length
    ? 'Invalid source grid or alignment for ' + rejected.join(', ') + '. These layers were skipped.'
    : undefined
  return { layers, warning }
}

/** Copy the exact intersecting source pixels. Nothing is reprojected, resampled or filled. */
export function alignedProduct(input: RasterLayer, frame: Frame, role: LocalRole): Product {
  const { source, resolution, nativeBounds, width, height } = input
  const step = resolution[0]
  const dx = (nativeBounds[0] - frame.west) / step,
    dy = (frame.north - nativeBounds[3]) / step
  const x0 = Math.round(dx),
    y0 = Math.round(dy)
  if (source.crs !== frame.crs) throw Error('Use a GeoTIFF with embedded ' + frame.crs + '.')
  if (
    (step !== 1 && step !== 0.5) ||
    resolution[1] !== -step ||
    !nativeBounds.every(Number.isFinite) ||
    Math.abs(dx - x0) > 1e-6 ||
    Math.abs(dy - y0) > 1e-6 ||
    Math.abs(nativeBounds[2] - nativeBounds[0] - width * step) > 1e-6 ||
    Math.abs(nativeBounds[3] - nativeBounds[1] - height * step) > 1e-6
  )
    throw Error('Align the GeoTIFF to a north-up 1 m or 0.5 m grid.')
  const left = Math.max(0, x0),
    top = Math.max(0, y0)
  const right = Math.min(frame.width / step, x0 + width),
    bottom = Math.min(frame.height / step, y0 + height)
  if (right <= left || bottom <= top) throw Error('No GeoTIFF cells overlap this plot.')
  const grid = {
    west: frame.west + left * step,
    north: frame.north - top * step,
    width: right - left,
    height: bottom - top,
    resolution: step,
  }
  const values = new Float64Array(grid.width * grid.height).fill(NaN)
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      const value = input.values[(y - y0) * width + x - x0]
      if (Number.isFinite(value) && value !== input.noData) values[(y - top) * grid.width + x - left] = value
    }
  }
  const result = product({
    id: 'local-' + input.id,
    label: input.name,
    reference: localRoles[role],
    description:
      'Local GeoTIFF, clipped at native resolution. You supplied the vertical reference. No datum conversion was applied.',
    source: source.sha256,
    metres: role !== 'scalar',
    ramp: 'Spectral',
    grid,
    values,
  })
  if (!result.valid) throw Error('No valid GeoTIFF cells overlap this plot.')
  if (result.metres && result.domain && !Number.isFinite(Math.fround((result.domain[1] - result.domain[0]) * 100)))
    throw Error('This range cannot be shown as metre relief. Check NoData or import as colour only.')
  return result
}
