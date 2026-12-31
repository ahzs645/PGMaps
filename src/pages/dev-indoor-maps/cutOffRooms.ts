/**
 * The rooms that nobody could reach any more under a set of rules: from an entrance, or from the rest of the
 * building. Before a closure is saved, so that nobody is cut off by accident. No DOM.
 */
import { insideMetres, isInside, type XZ } from './areaShape'
import { areaState, doorState, type CampusFloor, type CampusRules, type Closure } from './campusRules'
import { readCampusTime } from './openHours'
import type { Candidate } from './entrances'
import { floorOf, type RouteGraph } from './routeGraph'
import { ruledGraph } from './ruledRoute'

export interface CutOff {
  room: string
  floor: CampusFloor
  /** It is in the closed area itself. */
  inside: boolean
  /** When that starts, where it has not already. */
  from?: Date
}

/** A door with weekly hours opens again by itself, so it cuts nobody off. An area with hours counts as on. */
const lasting = (rules: CampusRules): CampusRules => ({
  ...rules,
  doors: rules.doors.flatMap((rule) => (rule.hours ? (rule.closed ? [{ ...rule, hours: undefined }] : []) : [rule])),
  areas: rules.areas.filter((a) => a.mode === 'closed').map((area) => ({ ...area, hours: undefined })),
})

/** The places that hang together with the outdoors, or with most of the building, by their position in `places`. */
function reached(graph: RouteGraph, entrances: readonly Candidate[], rules: CampusRules, at: Date) {
  const ruled = ruledGraph(graph, rules, at)
  const { patch } = ruled.question('shut')
  const shut = new Set(patch.flags.map(([edge]) => edge))
  const outside = graph.v.length
  const parent = Int32Array.from({ length: outside + 1 }, (_, i) => i)
  const root = (i: number) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]]
    return i
  }
  const join = (a: number, b: number) => (parent[root(a)] = root(b))
  ;[...graph.e, ...patch.add].forEach(({ a, b }, i) => shut.has(i) || join(a, b))
  const areas = rules.areas.filter((area) => area.mode === 'closed' && areaState(area, at).on)
  const byName = new Map(graph.places.map((p) => [p.n + ' ' + (p.d.length ? floorOf(graph, p.d[0]) : ''), p]))
  for (const { room, indoorRoom, floor, x, z, via, sill, descent } of entrances) {
    const line = [[x, z], ...(via ?? []).slice(0, sill)]
    const blocked =
      rules.doors.some((rule) => 'entrance' in rule.at && rule.at.entrance === room && !doorState(rule, at).open) ||
      areas.some((area) => area.floor === floor && (isInside([x, z], area.ring) || insideMetres(line, area.ring) > 0))
    const hall = byName.get((indoorRoom ?? room) + ' ' + (descent ? '1' : floor))
    if (!blocked && hall) for (const vertex of hall.d) join(vertex, outside)
  }
  const groups = new Map<number, number[]>()
  graph.places.forEach(({ d }, i) => {
    for (const group of new Set(d.map(root))) groups.set(group, [...(groups.get(group) ?? []), i])
  })
  const main = [...groups.values()].reduce((a, b) => (b.length > a.length ? b : a), [])
  return { places: new Set(main), ruled }
}

const start = ({ from }: Closure) => from && readCampusTime(from.includes('T') ? from : from + 'T00:00')
/** Different days on which something new closes. More than this many are not looked at. */
const MOST = 12
const pause = () => new Promise((done) => setTimeout(done))

/** Looks at the rules as they are at a time and at the start of each closure after it, resting in between. */
export async function cutOffRooms(
  graph: RouteGraph,
  entrances: readonly Candidate[],
  all: CampusRules,
  at: Date,
  signal?: AbortSignal,
): Promise<CutOff[]> {
  const rules = lasting(all)
  const usual = reached(graph, entrances, { links: rules.links, doors: [], areas: [] }, at).places
  const starts = [...rules.areas, ...(rules.outages ?? []), ...rules.doors.flatMap((d) => d.closed ?? [])]
    .flatMap((item) => start(item) ?? [])
    .filter((time) => time > at)
  const times = [...new Set(starts.map(Number))].sort((a, b) => a - b).slice(0, MOST)
  const found = new Map<number, CutOff>()
  for (const time of [undefined, ...times.map((ms) => new Date(ms))]) {
    await pause()
    signal?.throwIfAborted()
    const { places, ruled } = reached(graph, entrances, rules, time ?? at)
    for (const i of usual) {
      if (found.has(i)) continue
      const { key, n, d } = graph.places[i]
      const floor = floorOf(graph, d[0])
      const inside = !!ruled.closedAt({ key, floor, local: [Infinity, Infinity] as XZ })
      if (inside || !places.has(i)) found.set(i, { room: n, floor, inside, ...(time && { from: time }) })
    }
  }
  return [...found.values()].sort((a, b) => a.room.localeCompare(b.room))
}
