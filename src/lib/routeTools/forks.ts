/**
 * The forks a route passes: junctions of the line network where another way leaves the one being
 * walked, for "fork ahead" alerts (`src/lib/activity/walkAlerts.ts`).
 *
 * Tile seams, name changes and a second copy of the same trail from another provider also meet at a
 * vertex but are not a choice to a walker, so ways that leave in nearly the same direction count once.
 *
 * DOM-free and Hermes-safe.
 */
import { bearingDegrees, cumulativeMetres, type LngLat } from './geometry'
import type { NetworkEdge } from './lineNetwork'

export interface RouteFork {
  point: LngLat
  /** Metres from the start of the route. */
  along: number
  /** Which way the route goes on. */
  turn: 'left' | 'right' | 'straight'
  /** The trail the route follows after the fork, when it has a name. */
  name?: string
}

/** Ways leaving within this many degrees of each other are one way. */
const SAME_WAY_DEGREES = 25
/** How far along a way its direction is read, past the wobble at the junction itself. */
const LOOK_METRES = 18
/** A way shorter than this that leads nowhere is a stub in the drawing. */
const STUB_METRES = 25
/** Forks closer than this are one place on the ground. */
const MERGE_METRES = 20

const turnBetween = (a: number, b: number) => ((b - a + 540) % 360) - 180

/** Direction from the first point to where the line is `metres` along. */
function heading(line: readonly LngLat[], metres = LOOK_METRES): number | null {
  const at = cumulativeMetres(line)
  if (!(at[at.length - 1] > 0)) return null
  let i = at.findIndex((d) => d >= metres)
  if (i < 0) i = line.length - 1
  if (at[i] === 0) return null
  const t = at[i] > metres ? (metres - at[i - 1]) / (at[i] - at[i - 1]) : 1
  const a = line[i - 1]
  const b = line[i]
  return bearingDegrees(line[0], [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
}

const key = (p: readonly number[]) => p[0].toFixed(7) + ',' + p[1].toFixed(7)

export function forksAlong(geometry: ReadonlyMap<number, NetworkEdge>, path: readonly LngLat[]): RouteFork[] {
  if (path.length < 2) return []
  const ways = new Map<string, { line: LngLat[]; edge: NetworkEdge }[]>()
  for (const edge of geometry.values()) {
    const line = edge.path.map((v) => v.point)
    for (const way of [line, [...line].reverse()]) {
      const id = key(way[0])
      const list = ways.get(id)
      if (list) list.push({ line: way, edge })
      else ways.set(id, [{ line: way, edge }])
    }
  }
  const at = cumulativeMetres(path)
  const total = at[at.length - 1]
  const forks: RouteFork[] = []
  for (let i = 1; i < path.length - 1; i++) {
    const here = ways.get(key(path[i]))
    if (!here || here.length < 3 || at[i] < 10 || total - at[i] < 10) continue
    const back = heading(path.slice(0, i + 1).reverse())
    const on = heading(path.slice(i))
    if (back == null || on == null) continue
    // The way in and the way on are taken; what is left must point somewhere else.
    const other = here.some(({ line, edge }) => {
      const end = ways.get(key(line[line.length - 1]))
      if (edge.length < STUB_METRES && (end?.length ?? 0) < 2) return false
      const way = heading(line)
      return (
        way != null &&
        Math.abs(turnBetween(way, back)) > SAME_WAY_DEGREES &&
        Math.abs(turnBetween(way, on)) > SAME_WAY_DEGREES
      )
    })
    if (!other) continue
    const turned = turnBetween((back + 180) % 360, on)
    const name = here.find(({ line }) => key(line[1]) === key(path[i + 1]))?.edge.name
    const fork: RouteFork = {
      point: path[i],
      along: at[i],
      turn: Math.abs(turned) < 35 ? 'straight' : turned < 0 ? 'left' : 'right',
      ...(name ? { name } : {}),
    }
    const last = forks[forks.length - 1]
    if (last && fork.along - last.along < MERGE_METRES) continue
    forks.push(fork)
  }
  return forks
}
