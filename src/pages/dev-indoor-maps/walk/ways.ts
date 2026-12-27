/** The doors, stairs and lifts that a walker is next to. No DOM. */
import type { Place } from './footing'
import type { IndoorWay } from './indoorWays'

/** Metres: how near a way is offered, along the floor and up or down. */
const NEAR = 2.4
const LEVEL = 1.6
/** As many as fit on a phone. */
const MOST = 5

/** Nearest first, each thing to do once. */
export function waysNear(ways: readonly IndoorWay[], [x, y, z]: Place): IndoorWay[] {
  const said = new Set<string>()
  return ways
    .map((way) => ({ way, far: Math.hypot(way.at[0] - x, way.at[1] - z) }))
    .filter(({ way, far }) => far < NEAR && Math.abs(way.y - y) < LEVEL)
    .sort((a, b) => a.far - b.far)
    .flatMap(({ way }) => (said.has(way.label) ? [] : (said.add(way.label), way)))
    .slice(0, MOST)
}

/** Which way someone looks who came by it: on through a door, and as before off a stair or a lift. */
export function facing({ kind, at, to }: IndoorWay, before: number) {
  if (kind !== 'door') return before
  return ((Math.atan2(to.at[0] - at[0], at[1] - to.at[1]) * 180) / Math.PI + 360) % 360
}

/** The doors as someone outside comes to them. */
export const waysIn = (floor: IndoorWay['to']['floor'], ways: readonly IndoorWay[]): IndoorWay[] =>
  ways.flatMap(({ kind, at, y, to, exit }) =>
    kind === 'door' && !exit && floor !== 'outdoors'
      ? [{ kind, at: to.at, y: to.y, to: { floor, at, y }, label: 'Go in' }]
      : [],
  )
