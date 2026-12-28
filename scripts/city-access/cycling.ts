import type { LineString } from 'geojson'
import type { Candidate } from '../../src/lib/cityAccess/buildOrder'
import { addCrossings, signalWait } from '../../src/lib/cityAccess/crossings'
import { groupArcs, type Arc } from '../../src/lib/cityAccess/network'
import type { LonLat, ProposedLink, Season } from '../../src/lib/cityAccess/types'
import { along, lineMetres, metresBetween, metresToLine, PointIndex } from './geo'
import { readCyclingGraph, readFeatures, type CityConfig } from './inputs'
import type { cityStreets, crossingWaits } from './streets'

/** What a test run can change about riding. */
export type Riding = {
  kmh: number
  climbSecondsPerMetre: number
  /** The most traffic stress that still counts as calm. */
  calmStress: number
  /** Waits at crossings, times this. */
  crossings: number
  season: Season
}
export const usualRiding = ({ cycle }: CityConfig): Riding => ({ ...cycle, crossings: 1, season: 'usual' })

const QUIET = new Set(['cycleway', 'path', 'living_street', 'pedestrian', 'residential', 'service', 'track'])
/** Not ploughed with the streets. */
const PATHS = new Set(['path', 'footway', 'track', 'steps', 'pedestrian'])

/** The cycling network, and the times along it for any set of assumptions. */
export function readCycling(
  config: CityConfig,
  streetAt: ReturnType<typeof cityStreets>,
  waitAt: ReturnType<typeof crossingWaits>,
) {
  const { graph, geometry } = readCyclingGraph(config.inputs.cycling)
  const points: LonLat[] = Array.from({ length: graph.n }, (_, i) => [graph.nodeLon(i), graph.nodeLat(i)])
  const pushing = config.walk.kmh / 3.6
  const rankOf = (kind: string) => config.crossings.streets.findIndex(({ cycling }) => cycling.includes(kind)) + 1
  const arcs = Array.from({ length: graph.n }, (_, from) => from).flatMap((from) =>
    Array.from({ length: graph.indptr[from + 1] - graph.indptr[from] }, (_, i) => {
      const arc = graph.indptr[from] + i
      const kind = graph.meta.classes[graph.arcCls[arc]]
      const line = geometry.edgeCoords(graph.arcEdge[arc])
      const middle = (line.length >> 2) * 2
      return {
        from,
        to: graph.head[arc],
        length: graph.arcLen[arc] / graph.DM,
        climb: graph.arcGain[arc] / graph.CM,
        stress: graph.edgeStress[graph.arcEdge[arc]] / 100,
        kind,
        rank: rankOf(kind),
        cleared: !PATHS.has(kind) && streetAt([line[middle], line[middle + 1]]).cleared,
        canRide: (graph.arcFlags[arc] & 2) > 0,
        canPush: (graph.arcFlags[arc] & 1) > 0,
      }
    }),
  )
  const waits = new Map<string, number>()
  const wait = (node: number, rank: number) => {
    const key = `${node},${rank}`
    const known = waits.get(key) ?? waitAt(points[node], rank)
    waits.set(key, known)
    return known
  }

  const nodeRank = new Uint8Array(graph.n)
  for (const { from, to, rank } of arcs) for (const node of [from, to]) nodeRank[node] = Math.max(nodeRank[node], rank)
  const { cycleSeconds, walkSeconds } = config.crossings.signal
  const newSignal = signalWait(cycleSeconds, walkSeconds)
  /** Half the wait to cross a busy street where a new link does, which comes with a signal if there is nothing better. */
  const newCrossing = (node: number, rank: number) =>
    nodeRank[node] > rank ? Math.min(wait(node, nodeRank[node]), newSignal) / 2 : 0

  /**
   * Every arc is turned round, so one search from a shop gives every home's ride to it. `calm` rides
   * the quiet streets and walks the bike along the rest; `any` rides wherever it is allowed.
   */
  const network = ({ kmh, climbSecondsPerMetre, calmStress, crossings, season }: Riding) => {
    const riding = kmh / 3.6
    const calm: Arc[] = []
    const any: Arc[] = []
    const calmRank: number[] = []
    const anyRank: number[] = []
    for (const { from, to, length, climb, stress, kind, rank, cleared, canRide, canPush } of arcs) {
      const snow = cleared ? 'cleared' : 'uncleared'
      const winter = season === 'winter'
      const rides = canRide && !(winter && PATHS.has(kind))
      const ride = rides
        ? length / (riding * (winter ? config.winter.cycle[snow] : 1)) + climb * climbSecondsPerMetre
        : Infinity
      const push =
        canPush || (canRide && !rides) ? length / (pushing * (winter ? config.winter.walk[snow] : 1)) : Infinity
      // A painted lane is enough on a collector and not on an arterial.
      const isCalm =
        stress <= calmStress || QUIET.has(kind) || (kind.startsWith('tertiary') && stress <= calmStress + 0.2)
      const quickest = Math.min(ride, push)
      if (!Number.isFinite(quickest)) continue
      any.push([to, from, quickest])
      anyRank.push(rank)
      const gentle = isCalm ? quickest : push
      if (!Number.isFinite(gentle)) continue
      calm.push([to, from, gentle])
      calmRank.push(rank)
    }
    const waitFor = (node: number, rank: number) => crossings * wait(node, rank)
    return {
      calm: groupArcs(graph.n, addCrossings(graph.n, calm, calmRank, waitFor)),
      any: groupArcs(graph.n, addCrossings(graph.n, any, anyRank, waitFor)),
    }
  }
  return { points, height: (node: number) => graph.nodeZ(node), nodeRank, newCrossing, geometry, network }
}

type Cycling = ReturnType<typeof readCycling>

/** The commonest street name along a line, and the names met at its two ends. */
function streetNames({ geometry }: Cycling) {
  const spots: LonLat[] = []
  const names: string[] = []
  for (let edge = 0; edge < geometry.nEdges; edge++) {
    const { name } = geometry.edgeInfo(edge)
    if (!name) continue
    const flat = geometry.edgeCoords(edge)
    const line: LonLat[] = []
    for (let i = 0; i < flat.length; i += 2) line.push([flat[i], flat[i + 1]])
    for (const spot of along(line, 15)) {
      spots.push(spot)
      names.push(name)
    }
  }
  const index = new PointIndex(spots)
  const near = (point: LonLat, metres: number) => index.within(point, metres).map((found) => names[found.index])
  return (line: LonLat[]) => {
    const walked = along(line, 25)
    const votes = new Map<string, number>()
    for (const point of walked) {
      const name = near(point, 25)[0]
      if (name) votes.set(name, (votes.get(name) ?? 0) + 1)
    }
    const [main, count] = [...votes].sort((a, b) => b[1] - a[1])[0] ?? ['', 0]
    const street = count >= walked.length / 3 ? main : null
    const crossing = (point: LonLat) => near(point, 60).find((name) => name !== street)
    return { street, ends: [crossing(line[0]), crossing(line.at(-1)!)] }
  }
}

/** The links the city proposes, joined to the streets they meet. */
export function readLinks(config: CityConfig, cycling: Cycling, areaOf: (point: LonLat) => string) {
  const { path, where } = config.inputs.links
  const { stepMetres, snapMetres, crashMetres, meetMetres } = config.links
  const { points, height, nodeRank, newCrossing } = cycling
  const streets = new PointIndex(points)
  const nameOf = streetNames(cycling)
  const crashes = readFeatures(config.inputs.crashes).map((crash) => ({
    point: (crash.geometry as { coordinates: LonLat }).coordinates,
    count: Number(crash.properties?.crashCount ?? 1),
  }))
  const links: (ProposedLink & { line: LonLat[]; metres: number; chain: { node: number; at: number }[] })[] = []
  for (const feature of readFeatures(path)) {
    if (!Object.entries(where).every(([key, value]) => feature.properties?.[key] === value)) continue
    const line = (feature.geometry as LineString).coordinates.map((point) => point.slice(0, 2) as LonLat)
    const chain: { node: number; at: number }[] = []
    along(line, stepMetres).forEach((point, i) => {
      const node = streets.within(point, snapMetres)[0]?.index
      if (node !== undefined && node !== chain.at(-1)?.node) chain.push({ node, at: i * stepMetres })
    })
    const { street, ends } = nameOf(line)
    const between = [...new Set(ends.filter(Boolean))].join(' to ')
    const area = areaOf(line[line.length >> 1])
    const metres = lineMetres(line)
    links.push({
      id: String(feature.properties?.OBJECTID),
      name: [street ?? `Path${area ? ` in ${area}` : ''}`, between].filter(Boolean).join(', '),
      km: Math.round(metres / 10) / 100,
      crashes: crashes.reduce(
        (sum, crash) => sum + (metresToLine(crash.point, line) <= crashMetres ? crash.count : 0),
        0,
      ),
      line,
      metres,
      chain,
    })
  }
  const loose = links.filter(({ chain }) => chain.length < 2).length
  if (loose) console.log(`  ${loose} links touch no street and add nothing`)

  const meet = (a: LonLat[], b: LonLat[]) =>
    [a[0], a.at(-1)!].some((end) => metresToLine(end, b) <= meetMetres) ||
    [b[0], b.at(-1)!].some((end) => metresToLine(end, a) <= meetMetres)
  const pairs = links.flatMap((a, i) =>
    links.slice(i + 1).flatMap((b, j): [number, number][] => (meet(a.line, b.line) ? [[i, i + 1 + j]] : [])),
  )

  /** What each link adds to the network. */
  const candidates = ({ kmh, climbSecondsPerMetre, crossings }: Riding): Candidate[] =>
    links.map(({ chain, metres }) => ({
      km: metres / 1000,
      arcs: chain.slice(1).flatMap(({ node, at }, i): Arc[] => {
        const { node: before, at: from } = chain[i]
        // Never quicker than the straight line, however the snapping fell.
        const riding = Math.max(at - from, metresBetween(points[before], points[node])) / (kmh / 3.6)
        // Between two points on the busy street the link runs along it, and otherwise it crosses.
        const rank = Math.min(nodeRank[before], nodeRank[node])
        const length = riding + crossings * (newCrossing(before, rank) + newCrossing(node, rank))
        const rise = (height(node) - height(before)) * climbSecondsPerMetre
        return [
          [node, before, length + Math.max(0, rise)],
          [before, node, length + Math.max(0, -rise)],
        ]
      }),
    }))
  return { links, pairs, candidates }
}
