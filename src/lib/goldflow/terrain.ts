/**
 * A creek drawn from bare ground: where water would gather and run, by the steepest of eight neighbours
 * (O'Callaghan and Mark 1984) on PGMaps' own drainage code. It is a reading of the ground's shape, not a survey: a
 * culvert, a bridge or a tailings pile can send it the wrong way, so the route has to be looked at.
 *
 * Hollows are filled to find the way out of them; goldflow leaves them, so a route can differ from its.
 * Free of DOM access.
 */
import { cellCentre, neighbourCells, type SurfaceGrid } from '@pgmaps/geo-toolkit/analysis/surface-grid'
import { MISSING, routeSurface } from '@/lib/watershed/flow'
import { snapPourPoint } from '@/lib/watershed/catchments'
import { median } from '@/lib/median'
import { buildNetwork, CreekError, type Reach } from './network'
import { sectionAt, wettedAt } from './section'

export interface Drainage {
  grid: SurfaceGrid
  directions: Int8Array
  next: Int32Array
  /** Square metres draining through each cell. */
  accumulation: Float64Array
}

export function drain(grid: SurfaceGrid): Drainage {
  const { directions, next, accumulation } = routeSurface(grid)
  return { grid, directions, next, accumulation }
}

export interface TraceOptions {
  /** Where the creek leaves, or null for where it runs off the terrain. */
  mouth: [x: number, y: number] | null
  /**
   * Where it starts, or null for where `startHa` drain to it. A river that comes in over the terrain's edge needs this:
   * the ground it drains outside is not counted, so a gully inside can look like the bigger stream.
   */
  head: [x: number, y: number] | null
  /** Without a `head`, the creek starts where this many hectares drain to it. */
  startHa: number
  /** Length of a reach, metres. */
  step: number
  /** Channel width, metres; with `rise`, only where the ground gives none. */
  width: number
  /** Reads each width from the ground this far above the creek's low line, metres. Null for one width throughout. */
  rise: number | null
  manning: number
}
export const traceDefaults = (): TraceOptions => ({
  mouth: null,
  head: null,
  startHa: 5,
  step: 20,
  width: 8,
  rise: null,
  manning: 0.035,
})

export interface TracedCreek {
  reaches: Reach[]
  /** Hectares of this terrain draining to the mouth, and to the top. */
  mouthHa: number
  topHa: number
  /** Reaches whose ground rises downstream, given the least slope instead. */
  levelled: number
}

const HECTARE = 10000
const SNAP_M = 30
const LEAST_SLOPE = 0.0005
const MOST_REACHES = 1500
const WIDTHS = [1, 80] as const

export function traceCreek(drainage: Drainage, options: TraceOptions): TracedCreek {
  const { grid, accumulation } = drainage
  const path = options.head ? pathDown(drainage, options.head, options.mouth) : pathUp(drainage, options)
  const [top, mouth] = [path[0], path.at(-1)!]

  const cells = path.map((cell) => cellCentre(grid, cell))
  const walked = cells.map(() => 0)
  for (let at = 1; at < cells.length; at++)
    walked[at] = walked[at - 1] + Math.hypot(cells[at][0] - cells[at - 1][0], cells[at][1] - cells[at - 1][1])
  // Nodes sit on cells, so reaches are kept to a few cells or more.
  const count = Math.round(walked.at(-1)! / Math.max(options.step, 3 * grid.cellM))
  if (count < 2)
    throw new CreekError('That creek is shorter than two reaches. Start it with less ground, or shorten the reaches.')
  if (count > MOST_REACHES)
    throw new CreekError(`That makes ${count} reaches, over the ${MOST_REACHES} this page runs. Make them longer.`)

  const nodes: { x: number; y: number; z: number }[] = []
  let at = 0
  for (let node = 0; node <= count; node++) {
    const wanted = (walked.at(-1)! * node) / count
    while (at < walked.length - 1 && walked[at + 1] <= wanted + 1e-9) at++
    const [x, y] = cells[at]
    const round = path
      .filter((_, index) => Math.abs(walked[index] - walked[at]) <= options.step / 2)
      .map((cell) => grid.values[cell])
    nodes.push({ x, y, z: median(round)! })
  }
  let levelled = 0
  const reaches = nodes.slice(1).map((to, index): Reach => {
    const from = nodes[index]
    const length = Math.hypot(to.x - from.x, to.y - from.y)
    const least = from.z - length * LEAST_SLOPE
    if (to.z > least) {
      to.z = least
      levelled++
    }
    return {
      x0: from.x,
      y0: from.y,
      x1: to.x,
      y1: to.y,
      length,
      downstream: index === count - 1 ? -1 : index + 1,
      slope: (from.z - to.z) / length,
      width: options.width,
      manning: options.manning,
      share: 1,
      trap: 0,
      z0: from.z,
      z1: to.z,
    }
  })
  return {
    reaches: options.rise === null ? reaches : widened(grid, reaches, options.rise),
    mouthHa: accumulation[mouth] / HECTARE,
    topHa: accumulation[top] / HECTARE,
    levelled,
  }
}

const snapped = ({ grid, directions, accumulation }: Drainage, at: [number, number]) =>
  snapPourPoint(grid, directions, accumulation, at, SNAP_M).cell

/** Down from a place, where the water goes, to the edge of the terrain or as near as it comes to the mouth. */
function pathDown(drainage: Drainage, head: [number, number], mouth: TraceOptions['mouth']): number[] {
  const path: number[] = []
  for (let cell = snapped(drainage, head); cell >= 0; cell = drainage.next[cell]) path.push(cell)
  if (!mouth) return path
  const off = path.map((cell) => {
    const [x, y] = cellCentre(drainage.grid, cell)
    return Math.hypot(x - mouth[0], y - mouth[1])
  })
  return path.slice(0, off.indexOf(off.reduce((least, each) => Math.min(least, each))) + 1)
}

/** Up from the mouth by the bigger branch, as long as enough drains to it. */
function pathUp(drainage: Drainage, { mouth, startHa }: TraceOptions): number[] {
  const { grid, directions, next, accumulation } = drainage
  let end = -1
  if (mouth) end = snapped(drainage, mouth)
  else
    accumulation.forEach((area, cell) => {
      if (directions[cell] !== MISSING && (end < 0 || area > accumulation[end])) end = cell
    })
  if (end < 0) throw new CreekError('That terrain has no elevations in it.')
  const start = startHa * HECTARE
  if (accumulation[end] < start)
    throw new CreekError(
      `Only ${(accumulation[end] / HECTARE).toFixed(1)} hectares drain to that mouth. Start the creek with less, or choose another mouth.`,
    )
  const path = [end]
  const near = new Int32Array(8)
  for (;;) {
    const here = path.at(-1)!
    neighbourCells(grid, here, near)
    let up = -1
    for (const cell of near)
      if (cell >= 0 && next[cell] === here && (up < 0 || accumulation[cell] > accumulation[up])) up = cell
    if (up < 0 || accumulation[up] < start) return path.reverse()
    path.push(up)
  }
}

/** Each reach as wide as the ground is, `rise` above its low line, the middle one of five so a side pool does not count. */
function widened(grid: SurfaceGrid, reaches: Reach[], rise: number): Reach[] {
  const network = buildNetwork(reaches)
  const read = reaches.map(({ length }, index) => {
    const section = sectionAt(network, grid, network.station[index] + length / 2)
    const floor = section.levels[section.lowest]
    const wet = floor === undefined || floor === null ? null : wettedAt(section, floor + rise)
    return wet && !wet.spills ? wet.width : null
  })
  return reaches.map((reach, index) => {
    const middle = median(read.slice(Math.max(0, index - 2), index + 3).filter((width) => width !== null))
    return middle === null ? reach : { ...reach, width: Math.min(WIDTHS[1], Math.max(WIDTHS[0], middle)) }
  })
}

/** The creek as a `network.csv`, which this page and goldflow both open. */
export function networkRows(reaches: readonly Reach[]): (string | number)[][] {
  const round = (value: number | null, places: number) => (value === null ? '' : Number(value.toFixed(places)))
  return [
    [
      'x0',
      'y0',
      'x1',
      'y1',
      'downstream',
      'slope',
      'width_m',
      'manning_n',
      'discharge_fraction',
      'trap',
      'smoothed_z0_m',
      'smoothed_z1_m',
    ],
    ...reaches.map((reach) => [
      ...[reach.x0, reach.y0, reach.x1, reach.y1].map((value) => round(value, 3)),
      reach.downstream,
      round(reach.slope, 6),
      round(reach.width, 2),
      reach.manning,
      reach.share,
      reach.trap,
      round(reach.z0, 3),
      round(reach.z1, 3),
    ]),
  ]
}
