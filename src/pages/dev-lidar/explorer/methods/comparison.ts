import { aggregatePointGrid } from '@pgmaps/geo-toolkit/grids'
import { numericDomain } from '@pgmaps/geo-toolkit/scales'
import type { SceneGeometry } from '@pgmaps/geo-toolkit/visualizations/react'
import {
  channelFor,
  continuous,
  pointColors,
  resolveRamp,
  valueText,
  type Attribute,
  type Channel,
  type Ramp,
  type Range,
} from '../attributes'
import { NAZKO, type Cloud, type Segmentation } from '../cloud'
import { gridGeometry, guides, NO_FILTERS, type Bounds } from '../sceneData'
import { TILE_SIZE_M } from '../tileMetrics'
import { num } from '../viewState'

export type Step = 'height' | 'classes' | 'segments' | 'species' | 'structure'
export type SegmentMode = 'segments' | 'score'
export type GridMode = 'surface' | 'voxels'
export type Destination = 'points' | 'section' | 'tiles' | 'rasters' | GridMode

export function stepsFor(cloud: Cloud) {
  const options: { value: Step; label: string }[] = [{ value: 'height', label: 'Height' }]
  if (cloud.models.filter((m) => m.semantic).length >= 2) options.push({ value: 'classes', label: 'Classes' })
  if (cloud.models.length >= 2) options.push({ value: 'segments', label: 'Segments' })
  if (cloud.models.some((m) => m.species && m.probability)) options.push({ value: 'species', label: 'Species' })
  options.push({ value: 'structure', label: 'Structure' })
  return options
}

export interface Layer {
  title: string
  geometry: SceneGeometry & { voxelSize?: number; columnHeights?: Float32Array }
  z: Range
  gradient?: string
  domain?: Range
  unit?: string
  categories?: Channel['categories']
  categoryIds?: Channel['values']
  note?: string
  // Both scenes use the row of the *same* Cloud. Segment numbers are local to one model.
  indexForRow: (row: number) => number | null
  rowForIndex: (index: number) => number
  read: (row: number) => string
}

function points(cloud: Cloud, model: Segmentation, key: Attribute, title: string, ramp: Ramp = 'Forest'): Layer {
  const channel = channelFor(cloud, model, key)
  const { domain, categories } = channel
  let positions = cloud.positions
  let z = cloud.heightRange
  if (key === 'elevation') {
    // Rebase for the renderer only. The scale and pick still read the original double-precision values.
    positions = cloud.positions.slice()
    for (let i = 0; i < cloud.ids.length; i++) positions[3 * i + 2] = channel.values[i] - domain[0]
    z = [0, domain[1] - domain[0]]
  }
  const layer: Layer = {
    title,
    geometry: { positions, colors: pointColors(cloud, channel, ramp, false, domain) },
    z,
    indexForRow: (i) => i,
    rowForIndex: (i) => i,
    read: (i) => valueText(channel, i, cloud),
  }
  if (continuous(channel)) {
    layer.domain = domain
    layer.gradient = resolveRamp(domain, ramp).gradient
    layer.unit = channel.unit
  } else if (key === 'instance') {
    const groups = new Set(model.instance)
    groups.delete(-1)
    layer.note = num(groups.size) + ' groups · Grey marks unassigned returns'
  } else if (key === 'rgb') layer.note = 'Red, green and blue · 8 bits per channel'
  else if (categories) {
    layer.categories = categories
    layer.categoryIds = channel.values
  }
  return layer
}

function structure(cloud: Cloud, mode: GridMode): Layer {
  const voxels = mode === 'voxels'
  const grid = aggregatePointGrid(cloud.positions, { origin: [0, 0, 0], size: 1, dimensions: voxels ? 3 : 2 })
  const ramp = voxels ? 'Viridis' : 'Forest'
  // A few dense ground cells can hide canopy structure on a linear ramp. Only colour uses logs.
  const colors = voxels ? Float64Array.from(grid.counts, Math.log) : grid.maxZ
  const geometry = gridGeometry(grid, colors, {
    voxels,
    minimum: 1,
    size: 1,
    ramp,
    reverse: false,
    flat: false,
    field: 'max',
    domain: voxels ? undefined : cloud.heightRange,
  })
  // Every occupied cell is drawn. Clicking one locates an actual highest return, breaking ties by input order.
  // Keep only the arrays needed by the readout and selection when caching the layer.
  const { assignments, counts, maxZ } = grid
  const peaks = grid.firstIndices.slice()
  for (let i = 0; i < assignments.length; i++) {
    const cell = assignments[i]
    if (cell >= 0 && cloud.positions[i * 3 + 2] > cloud.positions[peaks[cell] * 3 + 2]) peaks[cell] = i
  }
  return {
    title: voxels ? 'Returns per 1 m³ voxel · log scale' : 'Maximum height per 1 m² cell',
    geometry,
    z: [geometry.lower, geometry.upper],
    domain: voxels ? (numericDomain(grid.counts) ?? [0, 0]) : geometry.domain,
    unit: voxels ? '' : 'm',
    gradient: resolveRamp(geometry.domain, ramp).gradient,
    indexForRow: (i) => (assignments[i] < 0 ? null : assignments[i]),
    rowForIndex: (i) => peaks[geometry.indices[i]],
    read: (i) => {
      const cell = assignments[i]
      if (cell < 0) return 'Below voxel floor'
      const count = counts[cell]
      return num(count) + (count === 1 ? ' return' : ' returns') + ' · max ' + num(maxZ[cell], 3) + ' m'
    },
  }
}

export interface Comparison {
  a: Layer
  b: Layer
  title: string
  explanation: string
  links: Destination[]
}

/** These three layers depend only on the loaded cloud, independent of model selection or the camera.
 * Keep them for this session and never aggregate a grid until it is opened. */
export function methodLayers(cloud: Cloud) {
  let heights: Layer | undefined
  const grids: Partial<Record<GridMode, Layer>> = {}
  return {
    height: () => (heights ??= points(cloud, cloud.models[0], 'height', 'Height above ground')),
    grid: (mode: GridMode) => (grids[mode] ??= structure(cloud, mode)),
  }
}

export function compare(
  cloud: Cloud,
  step: Step | 'score',
  first: Segmentation,
  second: Segmentation,
  mode: GridMode,
  layers = methodLayers(cloud),
): Comparison {
  switch (step) {
    case 'height':
      return {
        a: cloud.elevation
          ? points(cloud, first, 'elevation', 'Source elevation · CGVD2013', 'Ice')
          : points(cloud, first, 'rgb', 'Recorded colour'),
        b: layers.height(),
        title: cloud.elevation ? 'Remove the terrain slope' : 'Read height from the scan',
        explanation: cloud.elevation
          ? 'Subtracting the terrain estimate from each elevation puts returns on a common ground level. Small negative heights are retained.'
          : 'The source already reports height above ground. Both scenes keep that geometry and switch from recorded RGB to a height scale. Absolute elevation is unavailable.',
        links: ['section', 'rasters'],
      }
    case 'classes':
      return {
        a: points(cloud, first, 'semantic', first.label),
        b: points(cloud, second, 'semantic', second.label),
        title: 'Compare predicted classes',
        explanation:
          'Each model uses its own class definitions. Check the legends before comparing colours. A return can have a predicted class even when no tree group includes it.',
        links: ['points'],
      }
    case 'segments':
      return {
        a: points(cloud, first, 'instance', first.label),
        b: points(cloud, second, 'instance', second.label),
        title: 'Compare tree groupings',
        explanation:
          'Pick a return to compare the groups that contain it. IDs are local to each model and colours repeat. A group may contain fragments or several trees.',
        links: ['points', 'section'],
      }
    case 'score':
      return {
        a: points(cloud, first, 'instance', first.label + ' groups'),
        b: points(cloud, first, 'score', first.label + ' score', 'Viridis'),
        title: 'Inspect a segment score',
        explanation:
          'Pick a return to see its group and the score saved by ' +
          first.label +
          '. Scores can exceed 1 and do not measure species probability. Grey marks missing assignments or scores.',
        links: ['points'],
      }
    case 'species':
      return {
        a: points(cloud, first, 'species', 'Predicted species ID'),
        b: points(cloud, first, 'probability', 'Prediction probability', 'Viridis'),
        title: 'Inspect a species prediction',
        explanation:
          (cloud.id === NAZKO
            ? 'The source lists a European species model.'
            : 'DetailView predicts a species ID for groups from ' + first.label + '.') +
          ' Unknown marks missing predictions. Numeric IDs and probabilities need field verification.',
        links: ['points'],
      }
    case 'structure':
      return {
        a: layers.height(),
        b: layers.grid(mode),
        title: mode === 'voxels' ? 'Count returns in space' : 'Trace the upper surface',
        explanation:
          (mode === 'voxels'
            ? 'Each cube counts returns in a 1 m band starting at ground level. Negative heights are excluded. Empty space can reflect gaps in sampling.'
            : 'Each column reaches the highest return in a 1 m square. Cells without returns stay blank. Pick a cell to locate its highest return.') +
          (cloud.tiles ? ' The Tiles view uses separate published metrics.' : ''),
        links: cloud.tiles ? [mode, 'tiles'] : [mode],
      }
  }
}

export function plotFrame(cloud: Cloud) {
  // A detail tile keeps coordinates in the full plot's local frame.
  const tile = cloud.detailTile === undefined ? undefined : cloud.tiles?.[cloud.detailTile - 1]?.fm
  const x = tile ? tile.tile_xmin - cloud.origin[0] : 0
  const y = tile ? tile.tile_ymin - cloud.origin[1] : 0
  const side = tile ? TILE_SIZE_M : cloud.size
  const lines = guides(side, true, NO_FILTERS, [])
  if (tile)
    for (let i = 0; i < lines.positions.length; i += 3) {
      lines.positions[i] += x
      lines.positions[i + 1] += y
    }
  return { x, y, side, lines }
}

export function boundsFor({ x, y, side }: ReturnType<typeof plotFrame>, { a, b }: Comparison): [Bounds, Bounds] {
  const min = Math.min(0, a.z[0], b.z[0])
  const max = Math.max(0, a.z[1], b.z[1])
  // PointScene expands cube-centre bounds by half a cell on either side. Match that framing on A.
  const half = (b.geometry.voxelSize ?? 0) / 2
  const dz = b.geometry.columnHeights ? 0 : half
  return [
    [x - half, y - half, min - dz, x + side + half, y + side + half, max + dz],
    [x, y, min, x + side, y + side, max],
  ]
}

export function highlightGroup(layer: Layer, model: Segmentation, row: number): Layer {
  const id = model.instance[row]
  const colors = new Uint8Array(layer.geometry.colors.length)
  for (let i = 0; i < model.instance.length; i++) {
    const selected = id >= 0 && model.instance[i] === id
    colors[3 * i] = selected ? 255 : 45
    colors[3 * i + 1] = selected ? 214 : 66
    colors[3 * i + 2] = selected ? 102 : 83
  }
  return {
    ...layer,
    geometry: { ...layer.geometry, colors },
    note: id >= 0 ? 'Gold marks group #' + id : 'This model assigned no group to the picked return',
  }
}

export function groupSize(a: Segmentation, b: Segmentation, row: number) {
  const idA = a.instance[row],
    idB = b.instance[row]
  let left = 0,
    right = 0,
    shared = 0
  for (let i = 0; i < a.instance.length; i++) {
    const inA = idA >= 0 && a.instance[i] === idA
    const inB = idB >= 0 && b.instance[i] === idB
    if (inA) left++
    if (inB) right++
    if (inA && inB) shared++
  }
  return { left, right, shared }
}
