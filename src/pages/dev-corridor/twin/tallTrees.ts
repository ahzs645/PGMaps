/**
 * Trees tall enough to reach a scanned wire, from the treetops, ground and wires that `scripts/corridor/tall_trees.py`
 * measured. A tree is taken as a stiff stick that falls whole from its foot, in any direction.
 */
import { pointOnBearing } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { wireElevation } from '@pgmaps/geo-toolkit/calculations/power-lines'
import type { Point, TwinSite } from './model'

/** Metres from a wire that the page reads as too close: the limit of its clearance condition, an example value. */
export const CLEARANCE = 6
/** The map zoom from which each tree is drawn standing, not only as a dot. */
export const TREES_FROM = 13.5

/** Heights are metres above the scan's zero; `along` and `across` are the span's own, right of it counted up. */
export type TreeRow = [
  lng: number,
  lat: number,
  along: number,
  across: number,
  foot: number,
  height: number,
  /** 1 where it stands at or past the edge of the cleared strip, null where the scan shows no edge. */
  outside: 0 | 1 | null,
  /** Ground every 3 m from 6 m behind the tree towards the wire, against its foot. */
  ground: number[],
  /** Highest plant in each metre of the same section, against its foot. */
  crowns: (number | null)[],
]
/** Metres right of the span at its start and end, the wire's height there, and its sag. */
export type WireRow = [y0: number, y1: number, z0: number, z1: number, sag: number]
export interface SpanRow {
  length: number
  wires: WireRow[]
  /** Treetops at least 5 m up beside this span. */
  seen: number
  tallest: number
  /** Metres out to the edge of the trees every 10 m along, left then right; null where there are none. */
  edges: [left: (number | null)[], right: (number | null)[]]
  trees: TreeRow[]
}
export interface TallTreePlace {
  tile: string
  /** Metres read each side of the line. */
  side: number
  spans: SpanRow[]
}
export type TallTreeData = Record<'beaverley' | 'mcbride-2021', TallTreePlace>

/** What a falling tree could do: touch a wire, come within `CLEARANCE` of one, or neither. */
export type Reach = 'touch' | 'near' | 'clear'

export interface NearestWire {
  wire: number
  /** Straight from the foot of the tree to the wire, metres. */
  distance: number
  /** The same over the ground, and how far the wire is above the foot. */
  level: number
  up: number
  /** Where on the span it is. */
  along: number
  across: number
}
export interface TallTree {
  /** Its place, which no other tree shares. */
  id: string
  /** The support its span starts at. */
  span: number
  point: Point
  /** The way to the nearest wire, degrees from north, and the side of the line it stands on. */
  bearing: number
  side: string
  height: number
  outside: boolean | null
  nearest: NearestWire
  /** Height less distance: how far past the wire it would reach, or how far short it falls. */
  spare: number
  reach: Reach
  row: TreeRow
}

export const reachOf = (spare: number): Reach => (spare >= 0 ? 'touch' : spare >= -CLEARANCE ? 'near' : 'clear')

const at = ([y0, y1, z0, z1, sag]: WireRow, t: number) => ({
  across: y0 + (y1 - y0) * t,
  height: wireElevation(z0, z1, sag, t),
})

/** The point of any wire of a span that is nearest to the foot of a tree. */
export function nearestWire(
  { length, wires }: Pick<SpanRow, 'length' | 'wires'>,
  foot: { along: number; across: number; height: number },
): NearestWire {
  const read = (wire: number, t: number): NearestWire => {
    const { across, height } = at(wires[wire], t)
    const level = Math.hypot(t * length - foot.along, across - foot.across)
    const up = height - foot.height
    return { wire, distance: Math.hypot(level, up), level, up, along: t * length, across }
  }
  return wires
    .map((_, wire) => {
      // Coarse steps find the right part of the wire, and halving them settles on the point.
      let step = 1 / 64
      let best = 0
      for (let i = 1; i <= 64; i++) if (read(wire, i * step).distance < read(wire, best).distance) best = i * step
      for (; step * length > 0.001; step /= 2)
        for (const t of [best - step, best + step])
          if (t >= 0 && t <= 1 && read(wire, t).distance < read(wire, best).distance) best = t
      return read(wire, best)
    })
    .reduce((a, b) => (b.distance < a.distance ? b : a))
}

const compass = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']
export const compassWord = (bearing: number) => compass[Math.round((((bearing % 360) + 360) % 360) / 45) % 8]
const middleOf = (values: readonly (number | null)[]) => {
  const known = values.filter((value) => value !== null).sort((a, b) => a - b)
  // Fewer trees than open ground beside it: the span has no edge to speak of.
  return known.length * 2 >= values.length && known.length ? known[Math.floor(known.length / 2)] : null
}

export interface SpanTrees {
  seen: number
  tallest: number
  /** Every tree listed, the one with the most to spare first. */
  trees: TallTree[]
  touch: TallTree[]
  near: TallTree[]
  /** The usual distance from the line to the trees, and which side of it that is. */
  strip: { side: string; metres: number | null }[]
  wires: WireRow[]
  length: number
  side: number
}

/** Reads one span. `bearing` is the way it runs, degrees from north. */
export function spanTrees(place: TallTreePlace, span: number, bearing: number): SpanTrees | null {
  const row = place.spans[span]
  if (!row) return null
  const trees = row.trees
    .map((tree): TallTree => {
      const [lng, lat, along, across, foot, height, outside] = tree
      const nearest = nearestWire(row, { along, across, height: foot })
      const spare = height - nearest.distance
      return {
        id: `${lng},${lat}`,
        span,
        point: [lng, lat],
        bearing: bearing + (Math.atan2(nearest.across - across, nearest.along - along) * 180) / Math.PI,
        side: compassWord(bearing + (across > 0 ? 90 : -90)),
        height,
        outside: outside === null ? null : outside === 1,
        nearest,
        spare,
        reach: reachOf(spare),
        row: tree,
      }
    })
    .sort((a, b) => b.spare - a.spare)
  return {
    seen: row.seen,
    tallest: row.tallest,
    trees,
    touch: trees.filter(({ reach }) => reach === 'touch'),
    near: trees.filter(({ reach }) => reach === 'near'),
    strip: row.edges.map((edges, right) => ({
      side: compassWord(bearing + (right ? 90 : -90)),
      metres: middleOf(edges),
    })),
    wires: row.wires,
    length: row.length,
    side: place.side,
  }
}

/** Every tree listed at a place, for the map. */
export const treesAt = (site: TwinSite): TallTree[] =>
  site.lines.flatMap(({ supports }) =>
    supports?.tallTrees ? supports.route.flatMap((_, index) => supports.tallTrees!(index)?.trees ?? []) : [],
  )
/** A place along the way a tree would fall, metres over the ground from its foot. */
export const towardsWire = ({ point, bearing }: TallTree, level: number) =>
  pointOnBearing(point, bearing, level) as Point

export interface FallSection {
  ground: { x: number; y: number }[]
  crowns: { x: number; y: number | null; to: number }[]
  /** The wires where they cross the section, the nearest one marked. */
  wires: { x: number; y: number; nearest: boolean }[]
  /** The way the tip takes, from upright to the ground. */
  arc: { x: number; y: number }[]
  /** The stem at its closest to the wire: from the foot, through the wire or as far towards it as it gets. */
  reached: { x: number; y: number }
  x: [number, number]
  y: [number, number]
}

/** The upright plane through a tree and the nearest point of a wire. X and Y are metres from the tree's foot. */
export function fallSection(
  { row, height, nearest }: TallTree,
  wires: readonly WireRow[],
  length: number,
): FallSection {
  const [, , along, across, foot, , , heights, tops] = row
  const ground = heights.map((y, i) => ({ x: i * 3 - 6, y }))
  const groundAt = (x: number) => {
    const i = Math.min(ground.length - 2, Math.max(0, Math.floor((x + 6) / 3)))
    return ground[i].y + ((ground[i + 1].y - ground[i].y) * (x - ground[i].x)) / 3
  }
  // Which way it falls, along the span and across it.
  const [dx, dy] = [(nearest.along - along) / nearest.level, (nearest.across - across) / nearest.level]
  const crossings = wires.flatMap((wire, i) => {
    if (i === nearest.wire) return [{ x: nearest.level, y: nearest.up, nearest: true }]
    const [y0, y1] = wire
    // Where the way it falls meets the wire, both straight as seen from above.
    const slope = (y1 - y0) / length
    const x = (y0 + slope * along - across) / (dy - slope * dx)
    const t = (along + dx * x) / length
    return Number.isFinite(x) && t >= 0 && t <= 1 ? [{ x, y: at(wire, t).height - foot, nearest: false }] : []
  })
  const arc: FallSection['arc'] = []
  for (let degrees = 90; degrees >= -60; degrees -= 2) {
    const angle = (degrees * Math.PI) / 180
    const tip = { x: height * Math.cos(angle), y: height * Math.sin(angle) }
    if (degrees < 90 && tip.y <= groundAt(tip.x)) break
    arc.push(tip)
  }
  const share = height / nearest.distance
  const right = Math.min(ground[ground.length - 1].x, Math.max(height, nearest.level) + 4)
  const seen = ground.filter(({ x }) => x <= right + 3)
  return {
    ground: seen,
    crowns: tops.flatMap((y, i) => (i - 6 > right ? [] : [{ x: i - 6, y, to: groundAt(i - 6) }])),
    wires: crossings.filter(({ x }) => x <= right),
    arc,
    reached: { x: nearest.level * share, y: nearest.up * share },
    x: [-6, right],
    y: [Math.min(...seen.map(({ y }) => y)) - 2, Math.max(height, nearest.up, ...tops.map((y) => y ?? 0)) + 1.5],
  }
}

const metres = (value: number) => `${value.toFixed(1)} m`
/** What one tree could do, for a card, a list or a label. */
export const reachWords = ({ reach, spare }: Pick<TallTree, 'reach' | 'spare'>) =>
  reach === 'touch'
    ? `Tall enough to reach the wire, with ${metres(spare)} to spare`
    : reach === 'near'
      ? `Falls ${metres(-spare)} short of the wire, inside the ${CLEARANCE}\u00a0m limit`
      : `Falls ${metres(-spare)} short of the wire`
export const reachColors: Record<Reach, string> = { touch: '#ff5a4d', near: '#f3b04c', clear: '#9fb4a3' }
