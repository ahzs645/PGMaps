import { gunzipSync, strFromU8 } from 'fflate'
import type { Campus, Floor } from './campus'
import ground from './campus-ground.json'
import { entranceCandidates } from './entrances'
import { facilityPaths } from './facilityRoutes'
import { lowerHalls } from './lowerFloors'
import { lowerLine } from './lowerJourney'
import { storeyElevation, type FloorLine, type Storey } from './mapFloors'
import { levelFloors } from './tripShape'
import type { Walking, XY } from './walking'

export type IndoorPaths = Map<Storey, FloorLine[]>
type Packet = { graph: string; outline: string; paths: [number, number, number[]][] }

/** Display only. Single points mark landings, never a shortcut through an intervening floor. */
export function indoorPaths(bytes: Uint8Array, manifest: Campus['manifest'], network: Walking) {
  const data: Packet = JSON.parse(strFromU8(gunzipSync(bytes)))
  if (data.graph !== manifest.revision || data.outline !== manifest.outline)
    throw Error('The indoor paths do not match this campus drawing.')
  const result: IndoorPaths = new Map()
  function add(line: FloorLine) {
    const lines = result.get(line.storey) ?? []
    lines.push(line)
    result.set(line.storey, lines)
  }
  const rise = (floor: Floor, height: number) => ground.floor1 + height + 0.1 - storeyElevation(floor)
  for (const [start, end, mm] of data.paths) {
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
      add({ storey: from, points: Array.from({ length: mm.length / 3 }, (_, i) => point(i * 3, from)) })
    }
  }
  // Stop at the outside sill. The outdoor layer owns the rest of each approach.
  for (const { x, z, floor, height, via, sill } of entranceCandidates(network)) {
    if (!via || !sill) continue
    const storey = floor as Floor
    add({ storey, points: [[x, z], ...via.slice(0, sill)].map(([a, b]) => [a, b, rise(storey, height)]) })
  }
  for (const hall of lowerHalls) {
    const at = (id: string): XY => [hall.nodes[id][0], hall.nodes[id][1]]
    for (const [id, [, , parent]] of Object.entries(hall.nodes))
      if (parent) add(lowerLine(hall, 'B', [at(id), at(parent)]))
    for (const { foot, upper } of hall.transfers) {
      add(lowerLine(hall, 'B', [at(foot)]))
      add(lowerLine(hall, '1', upper))
      if (upper.length > 1) add(lowerLine(hall, '1', [upper[0]]))
    }
  }
  for (const { level, points, rise } of facilityPaths())
    add({ storey: level, points: points.map(([x, z], i) => [x, z, 0.1 + (rise?.[i] ?? 0)]) })
  return result
}
