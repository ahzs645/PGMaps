/**
 * Fall lines on a hill's local metre grid (east x, south z). Shape thresholds follow
 * Brian Busch's Utah Ski Runs in 3D. See docs/ski-hills.md for the modelling choices here.
 * No map, renderer, network, clock or hill names.
 */
import { GROOMED_WIDTH, type SkiItem } from '../skiHill'

export interface Point {
  x: number
  z: number
}

export interface Ground {
  localWidth: number
  localHeight: number
  pixelSize: number
  elevationAt(x: number, z: number): number
}

interface Tree extends Point {
  heightM: number
  crownM: number
}

interface Line {
  osmWayId: number
  local: readonly Point[]
  widthM?: number
}

export interface Surface {
  ground: Ground
  depthM: number
  spacing: number
  elevation(x: number, z: number): number
}

export const SHAPES = ['straight', 'sideways', 'trough', 'ridge'] as const
export type Shape = (typeof SHAPES)[number]
export type RunItem = Extract<SkiItem, { type: 'run' }>

interface CrossSection extends Point {
  /** Distance along this way, and the unit vector to the skier's right. */
  at: number
  rx: number
  rz: number
  /** Positive distances from the centre. */
  left: number
  right: number
  leftSource: EdgeSource
  rightSource: EdgeSource
}

type EdgeSource = 'mapped' | 'trees' | 'estimated'

export interface Sample extends CrossSection {
  y: number
  /** Signed degrees. Positive is downhill, to the right, clockwise respectively. */
  pitch: number
  pull: number
  offset: number
  shape: Shape
}

interface Section<T> {
  way: number
  length: number
  samples: T[]
}

export type Part = Section<Sample>
export interface RunAnalysis {
  item: RunItem
  parts: Part[]
  /** By horizontal length across the mapped sections, including branches. */
  length: number
  shares: Record<Shape, number>
  dominant: Shape
  estimated: number
}

const DEG = 180 / Math.PI
const STEP = 5
const EDGE_LIMIT = 32
const clamp = (x: number, low: number, high: number) => Math.min(high, Math.max(low, x))
export const onGround = (g: Ground, x: number, z: number) => x >= 0 && z >= 0 && x <= g.localWidth && z <= g.localHeight

/** Illustrative cover, up to 75% thinner on local highs and thicker in hollows. */
export function surfaceFor(ground: Ground, spacing: number, depthM = 0): Surface {
  const h = (x: number, z: number) => ground.elevationAt(x, z)
  function covered(x: number, z: number) {
    const y = h(x, z)
    const d = Math.min(10, x, z, ground.localWidth - x, ground.localHeight - z)
    const mean = (h(x + d, z) + h(x - d, z) + h(x, z + d) + h(x, z - d)) / 4
    return y + depthM * (1 + clamp((mean - y) * 0.65, -0.75, 0.75))
  }
  return { ground, depthM, spacing: Math.max(ground.pixelSize, spacing), elevation: depthM ? covered : h }
}

/** Negative gradient, metres of fall per horizontal metre. Use the actual span at a grid boundary. */
export function fallAt(surface: Surface, x: number, z: number): Point {
  const { ground, spacing, elevation } = surface
  const d = Math.max(5, spacing / 2)
  const x0 = Math.max(0, x - d)
  const x1 = Math.min(ground.localWidth, x + d)
  const z0 = Math.max(0, z - d)
  const z1 = Math.min(ground.localHeight, z + d)
  return {
    x: (elevation(x0, z) - elevation(x1, z)) / (x1 - x0),
    z: (elevation(x, z0) - elevation(x, z1)) / (z1 - z0),
  }
}

/** Signed lateral tilt at a specified distance to the right of the centre. */
export function crossTilt(surface: Surface, s: CrossSection, across: number) {
  const g = fallAt(surface, s.x + across * s.rx, s.z + across * s.rz)
  return Math.atan(g.x * s.rx + g.z * s.rz) * DEG
}

export function shapeOf(offset: number, pull: number, left: number, right: number): Shape {
  const lean = Math.abs(left - right) / 2
  if (Math.abs(offset) >= 20 && Math.abs(pull) >= Math.max(4, lean)) return 'sideways'
  if (left >= 5 && right <= -5) return 'trough'
  if (left <= -5 && right >= 5) return 'ridge'
  return 'straight'
}

/** Index existing tree observations once. Require a pair near the same edge to discount lone trees. */
function edgeFinder(trees: readonly Tree[], ground: Ground) {
  const size = 36
  const grid = new Map<number, Tree[]>()
  const key = (x: number, z: number) => x + z * 100000
  for (const tree of trees) {
    if (
      tree.heightM < 3 ||
      tree.x < -size ||
      tree.z < -size ||
      tree.x > ground.localWidth + size ||
      tree.z > ground.localHeight + size
    )
      continue
    const k = key(Math.floor(tree.x / size), Math.floor(tree.z / size))
    const bin = grid.get(k)
    if (bin) bin.push(tree)
    else grid.set(k, [tree])
  }
  return (p: Point, rx: number, rz: number) => {
    const cx = Math.floor(p.x / size)
    const cz = Math.floor(p.z / size)
    const first = [Infinity, Infinity]
    const second = [Infinity, Infinity]
    for (let iz = cz - 1; iz <= cz + 1; iz++) {
      for (let ix = cx - 1; ix <= cx + 1; ix++) {
        const bin = grid.get(key(ix, iz))
        if (!bin) continue
        for (const tree of bin) {
          const dx = tree.x - p.x
          const dz = tree.z - p.z
          if (Math.abs(dx * rz - dz * rx) > 8) continue
          const across = dx * rx + dz * rz
          const w = Math.abs(across) - Math.min(3, tree.crownM)
          if (w < 3 || w > EDGE_LIMIT) continue
          const side = Number(across > 0)
          if (w < first[side]) {
            second[side] = first[side]
            first[side] = w
          } else if (w < second[side]) second[side] = w
        }
      }
    }
    return first.map((w, i) => (second[i] - w <= 8 ? (second[i] + w) / 2 : null))
  }
}

function measure(
  ground: Ground,
  line: Line,
  half: number,
  find: ReturnType<typeof edgeFinder> | null,
): Section<CrossSection> | null {
  const points = line.local.filter((p, i, a) => !i || p.x !== a[i - 1].x || p.z !== a[i - 1].z)
  if (points.length < 2 || points.some(({ x, z }) => !onGround(ground, x, z))) return null
  const height = (p: Point) => ground.elevationAt(p.x, p.z)
  if (height(points[0]) < height(points[points.length - 1])) points.reverse()

  const at = [0]
  for (let j = 1; j < points.length; j++) {
    at.push(at[j - 1] + Math.hypot(points[j].x - points[j - 1].x, points[j].z - points[j - 1].z))
  }
  const length = at[at.length - 1]
  const n = Math.ceil(length / STEP)
  const positions: Point[] = []
  for (let i = 0, j = 1; i <= n; i++) {
    const d = length * (i / n)
    while (j < at.length - 1 && d > at[j]) j++
    const t = (d - at[j - 1]) / (at[j] - at[j - 1])
    const a = points[j - 1],
      b = points[j]
    positions.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t })
  }

  const mapped = line.widthM && line.widthM > 0 ? line.widthM / 2 : null
  const raw = positions.map((p, i): CrossSection => {
    const a = positions[Math.max(0, i - 1)]
    const b = positions[Math.min(n, i + 1)]
    // Right is clockwise on a north-up map, where positive z is south.
    let dx = b.x - a.x,
      dz = b.z - a.z
    if (!dx && !dz) {
      dx = p.x - a.x
      dz = p.z - a.z
    }
    const span = Math.hypot(dx, dz) || 1
    const rx = -dz / span,
      rz = dx / span
    const [left, right] = !mapped && find ? find(p, rx, rz) : [null, null]
    return {
      ...p,
      at: length * (i / n),
      rx,
      rz,
      left: mapped ?? left ?? half,
      right: mapped ?? right ?? half,
      leftSource: mapped ? 'mapped' : left ? 'trees' : 'estimated',
      rightSource: mapped ? 'mapped' : right ? 'trees' : 'estimated',
    }
  })
  // Smooth spacing between individual trunks. Do not infer terrain past the measured grid.
  const samples = raw.map((s, i) => {
    const width = (side: 'left' | 'right', sign: number) => {
      let sum = 0,
        weight = 0
      for (let j = Math.max(0, i - 3); j <= Math.min(raw.length - 1, i + 3); j++) {
        const w = 4 - Math.abs(i - j)
        sum += raw[j][side] * w
        weight += w
      }
      const mean = sum / weight
      const limit = (p: number, d: number, max: number) => (d === 0 ? Infinity : (d > 0 ? max - p : -p) / d)
      return Math.min(mean, limit(s.x, sign * s.rx, ground.localWidth), limit(s.z, sign * s.rz, ground.localHeight))
    }
    return { ...s, left: width('left', -1), right: width('right', 1) }
  })
  return { way: line.osmWayId, length, samples }
}

export function prepareRuns(
  hill: { terrain: Ground; trees: readonly Tree[]; runs: readonly Line[] },
  items: readonly SkiItem[],
) {
  const byWay = new Map(hill.runs.map((line) => [line.osmWayId, line]))
  const find = edgeFinder(hill.trees, hill.terrain)
  return items.flatMap((item) => {
    if (item.type !== 'run') return []
    const parts = item.run.parts.flatMap(({ way, rating }) => {
      const line = byWay.get(way)
      if (!line) return []
      const half = GROOMED_WIDTH[rating ?? 'intermediate'] / 2
      const part = measure(hill.terrain, line, half, item.run.gladed ? null : find)
      return part ? [part] : []
    })
    const top = (part: Section<CrossSection>) => hill.terrain.elevationAt(part.samples[0].x, part.samples[0].z)
    parts.sort((a, b) => top(b) - top(a) || a.way - b.way)
    return [{ item, parts }]
  })
}

function analyse(surface: Surface, s: CrossSection): Sample {
  const { x, z, rx, rz } = s
  const g = fallAt(surface, x, z)
  const along = g.x * rz - g.z * rx
  const across = g.x * rx + g.z * rz
  const pitch = Math.atan(along) * DEG
  const pull = Math.atan(across) * DEG
  const offset = Math.atan2(across, along) * DEG
  const shape = shapeOf(offset, pull, crossTilt(surface, s, -s.left), crossTilt(surface, s, s.right))
  return { ...s, y: surface.elevation(x, z), pitch, pull, offset, shape }
}

export function analyseRuns(surface: Surface, runs: ReturnType<typeof prepareRuns>): RunAnalysis[] {
  return runs.map(({ item, parts: ways }) => {
    const parts = ways.map((way) => ({ ...way, samples: way.samples.map((s) => analyse(surface, s)) }))
    const shares = { straight: 0, sideways: 0, trough: 0, ridge: 0 }
    let length = 0,
      estimated = 0
    for (const part of parts) {
      length += part.length
      const end = part.samples.length - 1
      for (const [i, sample] of part.samples.entries()) {
        const weight = (part.length / end) * (i === 0 || i === end ? 0.5 : 1)
        shares[sample.shape] += weight
        estimated +=
          (weight * (Number(sample.leftSource === 'estimated') + Number(sample.rightSource === 'estimated'))) / 2
      }
    }
    if (length) for (const shape of SHAPES) shares[shape] /= length
    const dominant = SHAPES.reduce((a, b) => (shares[b] > shares[a] ? b : a))
    return { item, parts, length, shares, dominant, estimated: length ? estimated / length : 0 }
  })
}

/** Keep all displayed shares together at 100% even when rounding changes the last few points. */
function roundedShares<K extends string>(shares: Record<K, number>) {
  const keys = Object.keys(shares) as K[]
  const result = { ...shares }
  for (const k of keys) result[k] = Math.floor(shares[k] * 100)
  const remainder = (k: K) => shares[k] * 100 - result[k]
  const extra = 100 - keys.reduce((n, key) => n + result[key], 0)
  if (extra > 0 && extra <= keys.length) {
    keys.sort((a, b) => remainder(b) - remainder(a))
    for (const k of keys.slice(0, extra)) result[k]++
  }
  return result
}

export const percentages = (run: RunAnalysis) => roundedShares(run.shares)

/** The strip and its summary use just this section. Its samples are equally spaced. */
export function pullShares(part: Part) {
  const shares = { left: 0, mild: 0, right: 0 }
  const last = part.samples.length - 1
  for (const [i, { pull }] of part.samples.entries()) {
    const direction = Math.abs(pull) < 4 ? 'mild' : pull < 0 ? 'left' : 'right'
    shares[direction] += (i === 0 || i === last ? 0.5 : 1) / last
  }
  return roundedShares(shares)
}
