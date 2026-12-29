import { buildOrder } from './buildOrder'
import { PointIndex } from './geo'
import { goalRides, type Home, type Target } from './goalRides'
import { joinLink, linkCandidate, type Junctions } from './joinLink'
import { linkGroups } from './linkGroups'
import { groupArcs, timesFrom, type Arc, type Arcs } from './network'
import type { BuildGoal, CityAccess, LonLat, RideNetwork } from './types'

/** What a link that is not in the plan would do for a goal. */
export type DrawnLink = {
  km: number
  /** Junctions it meets. Under two it joins nothing. */
  meets: number
  gain: number
  people: number
  /** Share of the goal's trips that are a calm ride within the standard, without it and with it. */
  before: number
  after: number
}

/** How much each block's people count, by block. Everyone counts the same without it. */
export type BlockWeights = ArrayLike<number>

/** Opens a city's cycling network for trying links on and ordering them, by the same rules as the build order. */
export function openNetwork(network: RideNetwork, city: Pick<CityAccess, 'blocks' | 'services'>) {
  const { lon, lat, arcs, homes: from, rules } = network
  const points = lon.map((x, i): LonLat => [x / 1e5, lat[i] / 1e5])
  const streets = new PointIndex(points)
  const junctions: Junctions = {
    points,
    height: network.height.map((tenths) => tenths / 10),
    rank: network.rank,
    halfWait: network.halfWait.map((tenths) => tenths / 10),
  }
  const start = new Int32Array(points.length + 1)
  arcs.count.forEach((count, node) => (start[node + 1] = start[node] + count))
  const base: Arcs = {
    nodes: points.length,
    start,
    to: Int32Array.from(arcs.to),
    cost: Float64Array.from(arcs.cost, (tenths) => tenths / 10),
  }
  const homes = from.node.map((node, i): Home => ({ node, block: from.block[i], share: from.share[i] }))
  const { people: everyone, elementary, secondary, quintile } = city.blocks

  const candidate = (line: LonLat[]) => {
    const joined = joinLink(line, streets, rules)
    return { meets: joined.chain.length, ...linkCandidate(joined, junctions, rules) }
  }
  const withLinks = (added: Arc[]) => {
    if (!added.length) return base
    const all: Arc[] = []
    for (let node = 0; node < base.nodes; node++)
      for (let i = base.start[node]; i < base.start[node + 1]; i++) all.push([node, base.to[i], base.cost[i]])
    return groupArcs(base.nodes, [...all, ...added])
  }
  const setUp = (goalId: string, built: LonLat[][]) => {
    const goal = network.goals.find(({ id }) => id === goalId)
    if (!goal) throw new Error(`The network has no goal called ${goalId}`)
    const graph = withLinks(built.flatMap((line) => candidate(line).arcs))
    const targets = network.targets
      .filter(({ service }) => goal.services.includes(service))
      .map(({ service: id, zone, seeds, near }): Target => {
        const service = city.services.find((one) => one.id === id)!
        const people = { everyone, elementary, secondary }[service.who]
        return {
          service: id,
          standard: service.standard,
          times: timesFrom(graph, seeds),
          peopleIn: (block) => ((service.zone?.[block] ?? -1) === zone ? people[block] : 0),
          near: Array.from(near, Number),
        }
      })
    return { graph, ...goalRides(goal, homes, quintile, targets) }
  }
  const weigh = (origins: Home[], weights?: BlockWeights) =>
    weights && { weights: origins.map(({ block }) => weights[block]) }
  let kept: { goalId: string; built: LonLat[][]; ready: ReturnType<typeof setUp> } | null = null

  return {
    /** Tries a line for a goal, with the first links of an order already there. */
    tryLink(goalId: string, built: LonLat[][], line: LonLat[], weights?: BlockWeights): DrawnLink {
      if (kept?.goalId !== goalId || kept.built !== built) kept = { goalId, built, ready: setUp(goalId, built) }
      const { graph, origins, rides } = kept.ready
      const { meets, km, arcs } = candidate(line)
      const { share, steps } = buildOrder(graph, origins, rides, [{ km, arcs }], {
        most: 1,
        ...weigh(origins, weights),
      })
      const [step] = steps
      return { km, meets, gain: step?.gain ?? 0, people: step?.people ?? 0, before: share, after: step?.share ?? share }
    },
    /** Orders every link for a goal, with some blocks' people counting for more than others'. */
    order(goalId: string, lines: LonLat[][], weights?: BlockWeights): Pick<BuildGoal, 'share' | 'steps'> {
      const { graph, origins, rides } = setUp(goalId, [])
      return buildOrder(graph, origins, rides, lines.map(candidate), {
        together: linkGroups(lines, rules.meetMetres),
        ...weigh(origins, weights),
      })
    },
  }
}
