import { addArcs, groupArcs, improveTimes, removeArcs, type Arc, type Arcs, type Overlay } from './network'
import type { BuildStep } from './types'

/** One place a goal is ridden to: the time to it from every node, and who is counted where. */
export type Ride = {
  /** Seconds to the nearest one from every node before anything is built. */
  times: Float64Array
  standard: number
  /** People counted for this place at each origin. */
  people: number[]
  /** Whether each origin is close enough to ride from at all. The rest are in the share and not in the gain. */
  near: boolean[]
}

export type Candidate = {
  km: number
  /** Calm arcs the link adds, pointing away from the destination like the graph. */
  arcs: Arc[]
}

const MINUTE = 60
const CLEARLY = 1.05

/**
 * Orders links by what each adds a kilometre, given the ones already chosen. A link's score is the
 * people counted times the share by which their calm ride gets shorter, summed over the goal's
 * places: 100 people whose ride becomes a tenth shorter score 10. After each choice every remaining
 * link is scored again, so two links serving the same ride are not both credited with it. `together`
 * are links that meet, in twos and threes: a group is chosen when it beats every link alone, which
 * finds links that are little use until all of them are there. Stops when nothing adds anything, or after `most`.
 * `weights` make the people at some origins count for more in the score, and only there: the people and the
 * share a step reports are still everyone.
 */
export function buildOrder(
  graph: Arcs,
  origins: { node: number }[],
  rides: Ride[],
  links: Candidate[],
  { together = [], most = Infinity, weights }: { together?: number[][]; most?: number; weights?: number[] } = {},
) {
  const overlay: Overlay = new Map()
  const current = rides.map((ride) => ride.times.slice())
  const byNode = new Map<number, number[]>()
  origins.forEach(({ node }, i) => byNode.set(node, [...(byNode.get(node) ?? []), i]))

  const counted = origins.map((_, i) => Math.max(...rides.map((ride) => ride.people[i])))
  const wanted = rides.reduce((sum, ride) => sum + ride.people.reduce((total, people) => total + people, 0), 0)
  const share = () => {
    let within = 0
    rides.forEach((ride, r) =>
      origins.forEach(({ node }, i) => {
        if (current[r][node] <= ride.standard * MINUTE) within += ride.people[i]
      }),
    )
    return wanted ? within / wanted : 0
  }

  /** Score for one origin's ride getting shorter: the people, as much as they count, times the share it is shorter by. */
  const shorter = (ride: Ride, origin: number, before: number, after: number) => {
    const people = ride.people[origin] * (weights?.[origin] ?? 1)
    if (!people || !ride.near[origin]) return 0
    return Number.isFinite(before) ? (people * (before - after)) / before : people
  }

  // No street further away than the furthest ride that counts can be part of one, so the search stops there.
  const limits = rides.map(({ standard, people, near, times }) =>
    origins.reduce(
      (most, { node }, i) => (people[i] && near[i] ? Math.max(most, times[node]) : most),
      standard * MINUTE,
    ),
  )

  const build = (link: number, partners: number[]) => {
    const { arcs } = links[link]
    addArcs(overlay, arcs)
    left.delete(link)
    km += links[link].km
    let gain = 0
    const helped = new Set<number>()
    rides.forEach((ride, r) => {
      const times = current[r]
      const changed = improveTimes(graph, overlay, times, arcs, limits[r])
      for (const [node, before] of changed)
        for (const origin of byNode.get(node) ?? []) {
          gain += shorter(ride, origin, before, times[node])
          if (ride.people[origin] && ride.near[origin] && before - times[node] >= MINUTE) helped.add(origin)
        }
      markStale(r, changed.keys(), arcs)
    })
    steps.push({
      link,
      km,
      gain,
      people: [...helped].reduce((sum, origin) => sum + counted[origin], 0),
      share: share(),
      ...(partners.length && { with: partners }),
    })
  }

  // Trying a link looks at the nodes it makes quicker and their neighbours. Its answer for a ride
  // stands until something built since has changed one of those, which saves most of the work.
  const ways = reversed(graph)
  const stale = rides.map(() => new Uint8Array(graph.nodes))
  const markStale = (r: number, changed: Iterable<number>, arcs: Arc[]) => {
    const marks = stale[r]
    for (const node of changed) {
      marks[node] = 1
      for (let i = ways.start[node]; i < ways.start[node + 1]; i++) marks[ways.to[i]] = 1
      for (const [to] of overlay.get(node) ?? []) marks[to] = 1
    }
    for (const [from] of arcs) marks[from] = 1
  }
  type Trial = { links: number[]; arcs: Arc[]; km: number; rides: { gain: number; looked: number[] }[] }
  const trial = (chosen: number[]): Trial => ({
    links: chosen,
    arcs: chosen.flatMap((link) => links[link].arcs),
    km: chosen.reduce((sum, link) => sum + links[link].km, 0),
    rides: [],
  })
  const rateOf = (candidate: Trial) => {
    let gain = 0
    rides.forEach((ride, r) => {
      const known = candidate.rides[r]
      if (!known || known.looked.some((node) => stale[r][node])) {
        const times = current[r]
        addArcs(overlay, candidate.arcs)
        const changed = improveTimes(graph, overlay, times, candidate.arcs, limits[r])
        removeArcs(overlay, candidate.arcs)
        let added = 0
        for (const [node, before] of changed) {
          for (const origin of byNode.get(node) ?? []) added += shorter(ride, origin, before, times[node])
          times[node] = before
        }
        candidate.rides[r] = { gain: added, looked: [...changed.keys(), ...candidate.arcs.map(([from]) => from)] }
      }
      gain += candidate.rides[r].gain
    })
    return gain / candidate.km
  }

  const before = share()
  const steps: BuildStep[] = []
  const left = new Set(links.keys())
  let km = 0
  const singles = links.map((_, link) => trial([link]))
  let groups = together.map((group) => trial(group))
  while (left.size && steps.length < most) {
    let best: number[] = []
    let bestRate = 0
    const rates = new Map<number, number>()
    for (const link of left) {
      const rate = rateOf(singles[link])
      rates.set(link, rate)
      if (rate > bestRate) {
        best = [link]
        bestRate = rate
      }
    }
    // Best for its extra decisions: each link more has to make a group clearly better.
    let bestFair = bestRate
    for (const group of groups) {
      const fair = rateOf(group) / CLEARLY ** (group.links.length - 1)
      if (fair > bestFair) {
        best = [...group.links].sort((a, b) => rates.get(b)! - rates.get(a)!)
        bestFair = fair
      }
    }
    if (!best.length) break
    // Every answer still wanted is fresh now.
    for (const marks of stale) marks.fill(0)
    for (const link of best)
      build(
        link,
        best.filter((other) => other !== link),
      )
    groups = groups.filter((group) => group.links.every((link) => left.has(link)))
  }
  return { share: before, steps }
}

function reversed({ nodes, start, to, cost }: Arcs) {
  const arcs: Arc[] = []
  for (let from = 0; from < nodes; from++)
    for (let i = start[from]; i < start[from + 1]; i++) arcs.push([to[i], from, cost[i]])
  return groupArcs(nodes, arcs)
}
