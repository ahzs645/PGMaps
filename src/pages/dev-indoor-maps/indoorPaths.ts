import { gunzipSync, strFromU8 } from 'fflate'
import type { Campus, Floor } from './campus'
import ground from './campus-ground.json'
import { entranceCandidates, entranceDescent, entranceThreshold } from './entrances'
import { facilityPaths } from './facilityRoutes'
import { lowerHalls } from './lowerFloors'
import { lowerLine } from './lowerJourney'
import { storeyElevation, type FloorLine, type Storey } from './mapFloors'
import type { pathTypes } from './presentation'
import { levelFloors } from './tripShape'
import type { Walking, XY } from './walking'

export const pathOptions = [
  { value: 'all', label: 'All' },
  { value: 'main', label: 'Main' },
  { value: 'doors', label: 'Doors' },
  { value: 'entrances', label: 'Entrances' },
] as const
export type PathFilter = (typeof pathOptions)[number]['value']
type Kind = (typeof pathTypes)[number]['kind']
export type IndoorPaths = Map<Storey, (FloorLine & { kind: Kind })[]>
type Packet = {
  graph: string
  outline: string
  paths: [number, number, number[]][]
  doors: number[]
  alternate: number[]
}

/** Filtering the cached drawing never changes the worker's graph or a trip. */
export function visiblePaths(paths: IndoorPaths, filter: PathFilter, alternatives: boolean) {
  if (filter === 'all' && alternatives) return paths
  const shown: IndoorPaths = new Map()
  for (const [floor, lines] of paths)
    shown.set(
      floor,
      lines.filter(({ kind }) =>
        kind === 'alternate'
          ? alternatives && (filter === 'all' || filter === 'main')
          : filter === 'all' || kind === filter,
      ),
    )
  return shown
}

/** Every path of every type, each to be drawn in the colour of its type. */
export function pathsByType(paths: IndoorPaths) {
  return new Map([...paths].map(([floor, lines]) => [floor, lines.map((line) => ({ ...line, tone: line.kind }))]))
}

/** Display only. Single points mark landings, never a shortcut through an intervening floor. */
export function indoorPaths(bytes: Uint8Array, manifest: Campus['manifest'], network: Walking) {
  const data: Packet = JSON.parse(strFromU8(gunzipSync(bytes)))
  if (data.graph !== manifest.revision || data.outline !== manifest.outline)
    throw Error('The indoor paths do not match this campus drawing.')
  const result: IndoorPaths = new Map()
  function add(line: FloorLine, kind: Kind = 'main') {
    const lines = result.get(line.storey) ?? []
    lines.push({ ...line, kind })
    result.set(line.storey, lines)
  }
  const rise = (floor: Floor, height: number) => ground.floor1 + height + 0.1 - storeyElevation(floor)
  const doors = new Set(data.doors)
  const alternate = new Set(data.alternate)
  if (
    !data.doors ||
    !data.alternate ||
    data.alternate.some((i) => doors.has(i)) ||
    [...doors, ...alternate].some((i) => !Number.isInteger(i) || !data.paths[i])
  )
    throw Error('Invalid indoor path categories.')
  for (const [index, [start, end, mm]] of data.paths.entries()) {
    const from = levelFloors[start],
      to = levelFloors[end]
    if (!from || !to || mm.length < 6 || mm.length % 3 || !mm.every(Number.isSafeInteger))
      throw Error('Invalid indoor path.')
    const point = (i: number, floor: Floor): FloorLine['points'][number] => [
      mm[i] / 1000,
      mm[i + 1] / 1000,
      rise(floor, mm[i + 2] / 1000),
    ]
    if (from !== to) {
      add({ storey: from, points: [point(0, from)] })
      add({ storey: to, points: [point(mm.length - 3, to)] })
    } else {
      add(
        { storey: from, points: Array.from({ length: mm.length / 3 }, (_, i) => point(i * 3, from)) },
        doors.has(index) ? 'doors' : alternate.has(index) ? 'alternate' : 'main',
      )
    }
  }
  // Stop at the outside sill. The outdoor layer owns the rest of each approach.
  for (const candidate of entranceCandidates(network)) {
    const threshold = entranceThreshold(candidate)
    if (threshold) add(threshold, 'entrances')
    for (const { line } of entranceDescent(candidate)) add(line, 'entrances')
  }
  for (const hall of lowerHalls) {
    const at = (id: string): XY => [hall.nodes[id][0], hall.nodes[id][1]]
    for (const [id, [, , parent, label]] of Object.entries(hall.nodes))
      if (parent) add(lowerLine(hall, 'B', [at(id), at(parent)]), label === 'Door' ? 'doors' : 'main')
    for (const { foot, upper } of hall.transfers) {
      add(lowerLine(hall, 'B', [at(foot)]))
      add(lowerLine(hall, '1', upper))
      if (upper.length > 1) add(lowerLine(hall, '1', [upper[0]]))
    }
  }
  for (const { level, points, rise, kind } of facilityPaths())
    add({ storey: level, points: points.map(([x, z], i) => [x, z, 0.1 + (rise?.[i] ?? 0)]) }, kind)
  return result
}
