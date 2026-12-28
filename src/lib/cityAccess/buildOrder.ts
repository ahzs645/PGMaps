import { addArcs, improveTimes, removeArcs, type Arc, type Arcs, type Overlay } from './network'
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

/**
 * Orders links by what each adds a kilometre, given the ones already chosen. A link's score is the
 * people counted times the share by which their calm ride gets shorter, summed over the goal's
 * places: 100 people whose ride becomes a tenth shorter score 10. After each choice every remaining
 * link is scored again, so two links serving the same ride are not both credited with it. Stops
 * when no link adds anything.
 */
export function buildOrder(graph: Arcs, origins: { node: number }[], rides: Ride[], links: Candidate[]) {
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

  const evaluate = (link: Candidate, keep: boolean) => {
    addArcs(overlay, link.arcs)
    let gain = 0
    const helped = new Set<number>()
    rides.forEach((ride, r) => {
      const times = current[r]
      for (const [node, before] of improveTimes(graph, overlay, times, link.arcs)) {
        for (const origin of byNode.get(node) ?? []) {
          const people = ride.people[origin]
          if (!people || !ride.near[origin]) continue
          gain += Number.isFinite(before) ? (people * (before - times[node])) / before : people
          if (before - times[node] >= MINUTE) helped.add(origin)
        }
        if (!keep) times[node] = before
      }
    })
    if (!keep) removeArcs(overlay, link.arcs)
    return { gain, people: [...helped].reduce((sum, origin) => sum + counted[origin], 0) }
  }

  const before = share()
  const steps: BuildStep[] = []
  const left = new Set(links.keys())
  let km = 0
  while (left.size) {
    let best = -1
    let bestRate = 0
    for (const link of left) {
      const rate = evaluate(links[link], false).gain / links[link].km
      if (rate > bestRate) {
        best = link
        bestRate = rate
      }
    }
    if (best < 0) break
    left.delete(best)
    km += links[best].km
    steps.push({ link: best, km, ...evaluate(links[best], true), share: share() })
  }
  return { share: before, steps }
}
