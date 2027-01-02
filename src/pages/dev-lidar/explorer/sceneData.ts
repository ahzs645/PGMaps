import { polygonHull } from 'd3'
import { aggregatePointGrid, type PointGrid } from '@pgmaps/geo-toolkit/grids'
import { numericDomain } from '@pgmaps/geo-toolkit/scales'
import type { SceneGeometry } from '@pgmaps/geo-toolkit/visualizations/react'
import { resolveRamp, type Attribute, type Channel, type Ramp, type Range } from './attributes'
import type { Cloud, Coordinates, Segmentation } from './cloud'
import { openSides, type ClipBox } from './tools/clip'

export type SceneMode = 'points' | 'voxels' | 'surface'
/** Everything one scene can show together. Raster sheets and reference images sit below these. */
export const LAYER_KINDS = ['points', 'voxels', 'surface'] as const
export type LayerKind = (typeof LAYER_KINDS)[number]
export type SurfaceField = 'max' | 'mean' | 'min' | 'count' | 'terrain' | 'elevation'
export type Bounds = [number, number, number, number, number, number]

/** Only the paired pred_instance_fm and pred_score_fm fields have this display convention.
 * The preview and local Potree readers both expose them under the fm model. */
export function instanceScores(cloud: Cloud, mode: SceneMode, model: string, attribute: Attribute) {
  if (mode !== 'points' || attribute !== 'instance' || model !== 'fm') return
  const scores = cloud.models.find((m) => m.id === model)?.score
  if (scores?.length === cloud.ids.length && scores.some((v) => v >= 0 && Number.isFinite(v))) return scores
}

export const LOW_SCORE = 0.6
export function dimmedColors(colors: Uint8Array, scores: Float32Array) {
  const result = colors.slice()
  const limit = Math.fround(LOW_SCORE)
  for (let i = 0; i < scores.length; i++) {
    if (scores[i] >= 0 && scores[i] <= limit) result[3 * i] = result[3 * i + 1] = result[3 * i + 2] = 0x29
  }
  return result
}

export interface Filters {
  height: Range | null
  field: Range | null
  hidden: number[]
  assigned: boolean
  segment: number | null
  section: { axis: 'x' | 'y'; center: number; width: number } | null
  tile: number | null
  /** Keep what is inside a box, or outside it. */
  box: ClipBox | null
}
export const NO_FILTERS: Filters = {
  height: null,
  field: null,
  hidden: [],
  assigned: false,
  segment: null,
  section: null,
  tile: null,
  box: null,
}
export interface Selection {
  rows: Uint32Array
  visible: Uint8Array
  bounds: Bounds | null
}
export function selectRows(
  cloud: Cloud,
  channel: Channel,
  model: Segmentation,
  filter: Filters,
  boundary?: Uint8Array | null,
): Selection {
  const { height, field, assigned, hidden, section, segment, tile, box } = filter
  const n = cloud.ids.length,
    mask = new Uint8Array(n),
    indices = new Uint32Array(n)
  const p = cloud.positions
  let count = 0,
    xMin = Infinity,
    yMin = Infinity,
    zMin = Infinity,
    xMax = -Infinity,
    yMax = -Infinity,
    zMax = -Infinity
  if (boundary && boundary.length !== n) throw Error('Boundary does not match the plot')
  // Inclusive UI limits use the storage precision of each channel. A typed 0.1
  // must include a Float32 return stored at 0.10000000149.
  const hMin = height ? Math.fround(height[0]) : -Infinity
  const hMax = height ? Math.fround(height[1]) : Infinity
  const limit = channel.values instanceof Float32Array ? Math.fround : Number
  const vMin = field ? limit(field[0]) : -Infinity
  const vMax = field ? limit(field[1]) : Infinity
  const skip = new Set(hidden)
  const clip = box && openSides(cloud, box)
  const inside = box?.keep === 'inside'
  const values = field || hidden.length ? channel.values : null
  for (let i = 0; i < n; i++) {
    const x = p[i * 3],
      y = p[i * 3 + 1],
      z = p[i * 3 + 2],
      v = values ? values[i] : NaN
    if (boundary && !boundary[i]) continue
    if (z < hMin || z > hMax) continue
    if (field && !(v >= vMin && v <= vMax)) continue
    if (assigned && model.instance[i] < 0) continue
    if (segment !== null && model.instance[i] !== segment) continue
    if (tile !== null && cloud.tileIds?.[i] !== tile) continue
    if (hidden.length && skip.has(v)) continue
    if (section && Math.abs((section.axis === 'x' ? x : y) - section.center) > section.width / 2) continue
    if (
      clip &&
      inside !==
        (x >= clip.low[0] &&
          x <= clip.high[0] &&
          y >= clip.low[1] &&
          y <= clip.high[1] &&
          z >= clip.low[2] &&
          z <= clip.high[2])
    )
      continue
    mask[i] = 1
    indices[count++] = i
    xMin = Math.min(xMin, x)
    xMax = Math.max(xMax, x)
    yMin = Math.min(yMin, y)
    yMax = Math.max(yMax, y)
    zMin = Math.min(zMin, z)
    zMax = Math.max(zMax, z)
  }
  return {
    rows: indices.subarray(0, count),
    visible: mask,
    bounds: count ? [xMin, yMin, zMin, xMax, yMax, zMax] : null,
  }
}

/** Position and source-row buffers change together. Palette changes only need
 * new colours, so keep these buffers independent of the selected attribute. */
export function pointLayout(
  cloud: Cloud,
  selection: Selection,
  ghost: boolean,
  budget: number,
  picked: number | null = null,
) {
  const { rows, visible } = selection
  const length = ghost ? cloud.ids.length : rows.length
  const count = Math.min(budget, length)
  // selectRows emits unique rows in source order. Keep independent copies so
  // an editable render buffer can never modify source coordinates or filters.
  if (count === cloud.ids.length && rows.length === count) {
    return { positions: cloud.positions.slice(), indices: rows.slice(), all: true }
  }
  const indices = new Uint32Array(count)
  const positions = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    const k = Math.floor((i * length) / count)
    const id = ghost ? k : rows[k]
    indices[i] = id
    for (let c = 0; c < 3; c++) positions[i * 3 + c] = cloud.positions[id * 3 + c]
  }
  // A point chosen in another view should stay inspectable. Retain the exact draw limit
  // and never use an inspection to bypass an active inclusion filter.
  if (picked !== null && visible[picked] && count > 0 && count < length && !indices.includes(picked)) {
    indices[count - 1] = picked
    positions.set(cloud.positions.subarray(picked * 3, picked * 3 + 3), (count - 1) * 3)
  }
  return { positions, indices, all: false }
}

export function colorPoints(
  { positions, indices, all }: ReturnType<typeof pointLayout>,
  colors: Uint8Array,
  visible: Uint8Array,
) {
  // RGB can refer directly to the survey's measured bytes. Never recolour it in place.
  if (all) return { positions, indices, colors: colors.slice() }
  const rgb = new Uint8Array(positions.length)
  for (let i = 0; i < indices.length; i++) {
    const id = indices[i]
    if (visible[id]) {
      for (let c = 0; c < 3; c++) rgb[i * 3 + c] = colors[id * 3 + c]
    } else {
      rgb[i * 3] = 62
      rgb[i * 3 + 1] = 78
      rgb[i * 3 + 2] = 90
    }
  }
  return { positions, indices, colors: rgb }
}

export function pointGeometry(
  cloud: Cloud,
  colors: Uint8Array,
  selection: Selection,
  ghost: boolean,
  budget: number,
  picked: number | null = null,
) {
  return colorPoints(pointLayout(cloud, selection, ghost, budget, picked), colors, selection.visible)
}

export function selectedGrid(cloud: Cloud, rows: Uint32Array, size: number, dimensions: 2 | 3) {
  const xyz = new Float32Array(rows.length * 3)
  for (let i = 0; i < rows.length; i++) {
    const k = rows[i] * 3
    xyz[i * 3] = cloud.positions[k]
    xyz[i * 3 + 1] = cloud.positions[k + 1]
    xyz[i * 3 + 2] = cloud.positions[k + 2]
  }
  return aggregatePointGrid(xyz, { origin: [0, 0, 0], size, dimensions })
}
export const SURFACES: Record<SurfaceField, string> = {
  max: 'Maximum height',
  mean: 'Mean height',
  min: 'Minimum height',
  count: 'Return count',
  terrain: 'Mean terrain elevation',
  elevation: 'Maximum elevation',
}

/** Cell statistics use the complete filtered selection. A draw budget never enters the calculation. */
export function surfaceValues(grid: PointGrid, field: SurfaceField, cloud: Cloud, rows: Uint32Array) {
  if (field === 'max') return grid.maxZ
  if (field === 'mean') return grid.meanZ
  if (field === 'min') return grid.minZ
  if (field === 'count') return grid.counts
  if (!cloud.elevation) throw Error('Source elevation is unavailable')
  const values = new Float64Array(grid.counts.length)
  if (field === 'elevation') values.fill(-Infinity)
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i],
      cell = grid.assignments[i],
      elevation = cloud.elevation[row]
    if (cell < 0) continue
    if (field === 'terrain') values[cell] += (elevation - cloud.positions[row * 3 + 2]) / grid.counts[cell]
    else values[cell] = Math.max(values[cell], elevation)
  }
  return values
}
export function gridGeometry(
  grid: PointGrid,
  values: ArrayLike<number>,
  opts: {
    voxels: boolean
    minimum: number
    size: number
    ramp: Ramp
    reverse: boolean
    flat: boolean
    field: SurfaceField
    domain?: Range | null
  },
) {
  const { voxels, minimum, size, ramp, reverse, flat, field } = opts
  const domain = opts.domain ?? numericDomain(values) ?? ([0, 1] as Range)
  const scale = resolveRamp(domain, ramp, reverse)
  const n = grid.counts.length,
    positions = new Float32Array(n * 3),
    colors = new Uint8Array(n * 3),
    indices = new Uint32Array(n)
  const lengths = voxels ? undefined : new Float32Array(n)
  let k = 0,
    upper = -Infinity,
    lower = Infinity
  // Displaying counts as metres would invent a physical surface. Keep that colour map flat.
  const planar = !voxels && (flat || field === 'count')
  const floor = planar ? 0 : Math.floor(numericDomain(values)?.[0] ?? 0) - 0.05
  for (let i = 0; i < n; i++) {
    if (grid.counts[i] < minimum) continue
    const cx = grid.centers[i * 3],
      cy = grid.centers[i * 3 + 1],
      cz = grid.centers[i * 3 + 2]
    const top = planar ? 0.05 : values[i]
    positions[k * 3] = cx
    positions[k * 3 + 1] = cy
    positions[k * 3 + 2] = voxels ? cz : (top + floor) / 2
    if (lengths) lengths[k] = top - floor
    scale.writeRgb(colors, k * 3, values[i])
    indices[k] = i
    lower = Math.min(lower, voxels ? cz - size / 2 : floor)
    upper = Math.max(upper, voxels ? cz + size / 2 : top)
    k++
  }
  return {
    positions: positions.subarray(0, k * 3),
    colors: colors.subarray(0, k * 3),
    indices: indices.subarray(0, k),
    voxelSize: size,
    columnHeights: lengths?.subarray(0, k),
    domain,
    lower: k ? lower : 0,
    upper: k ? upper : 1,
  }
}

/** XY outline of loaded returns. This is a measured sample envelope, not a legal boundary. */
export function sampleHull(cloud: Cloud) {
  const xy = cloud.xy
  const points = Array.from(cloud.ids, (_, i): [number, number] =>
    xy ? [xy[2 * i], xy[2 * i + 1]] : [cloud.positions[i * 3], cloud.positions[i * 3 + 1]],
  )
  const hull = polygonHull(points)
  return hull && hull.length >= 3 ? hull : undefined
}

/** Location outlines, swath guides and the clip box use exactly the same camera as the returns. */
export function guides(
  size: number,
  grid: boolean,
  selection: Pick<Filters, 'tile' | 'section'> & Partial<Pick<Filters, 'box'>>,
  z = 0,
  light = false,
  tileOrigin?: [number, number],
  hull?: ReadonlyArray<readonly [number, number]>,
): SceneGeometry {
  const positions: number[] = [],
    colors: number[] = []
  const edge = (a: Coordinates, b: Coordinates, c: number[]) => {
    positions.push(...a, ...b)
    colors.push(...c, ...c)
  }
  const rect = (x: number, y: number, w: number, h: number, c: number[]) => {
    edge([x, y, z], [x + w, y, z], c)
    edge([x + w, y, z], [x + w, y + h, z], c)
    edge([x + w, y + h, z], [x, y + h, z], c)
    edge([x, y + h, z], [x, y, z], c)
  }
  if (grid) {
    const color = light ? [184, 198, 202] : [46, 71, 86]
    for (let t = 10; t < size; t += 10) {
      edge([t, 0, z], [t, size, z], color)
      edge([0, t, z], [size, t, z], color)
    }
    rect(0, 0, size, size, light ? [83, 114, 125] : [93, 125, 139])
  }
  const swath = selection.section
  if (swath) {
    const start = Math.max(0, swath.center - swath.width / 2),
      width = Math.min(size, swath.center + swath.width / 2) - start
    const gold = [251, 196, 88]
    if (swath.axis === 'x') rect(start, 0, width, size, gold)
    else rect(0, start, size, width, gold)
  }
  if (selection.tile !== null && tileOrigin) rect(tileOrigin[0], tileOrigin[1], 20, 20, [249, 192, 83])
  if (hull)
    for (let i = 0; i < hull.length; i++) {
      const a = hull[i],
        b = hull[(i + 1) % hull.length]
      edge([a[0], a[1], z], [b[0], b[1], z], light ? [22, 68, 147] : [73, 232, 226])
    }
  if (selection.box) {
    const ends = [selection.box.low, selection.box.high]
    const color = light ? [15, 118, 110] : [94, 234, 212]
    for (let axis = 0; axis < 3; axis++)
      for (let corner = 0; corner < 4; corner++) {
        const a = [0, 1, 2].map((i) => ends[i === axis ? 0 : i === (axis + 1) % 3 ? corner & 1 : corner >> 1][i])
        const b = [...a]
        b[axis] = ends[1][axis]
        edge(a as Coordinates, b as Coordinates, color)
      }
  }
  return { positions: new Float32Array(positions), colors: new Uint8Array(colors) }
}
