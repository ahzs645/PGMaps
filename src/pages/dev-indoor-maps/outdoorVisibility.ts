import { outdoorStairs, pathLines } from './campusPaths'
import { entranceCandidates } from './entrances'
import type { Storey } from './mapFloors'
import type { Walking } from './walking'

// Run from the ground to the terrace. The middle of L18 is a shared
// ground walk at J11, so the whole trail cannot have one floor number.
export const northDeck = ['e0302', 'e0301', 'e0300', 'e0299']
export const southDeck = ['e0316', 'e0317', 'e0318', 'e0340']

/** A campus overview and the two independent facilities have no main-building cut. */
export function pathCeiling(storey?: Storey) {
  return !storey || storey.includes('-') ? 4 : storey === 'B' ? 0 : Number(storey)
}

/** First main-campus floor at which each outdoor line and its tap target appear.
 * Shared ground paths stay visible through the basement. Never prune the router. */
export function outdoorLevels(network: Walking) {
  const { walks } = network
  const branches = new Map<string, number>()
  const degree = new Map<string, number>()
  const levels = new Map<string, number>()
  for (const { from, to } of walks.edges) {
    for (const node of [from, to]) degree.set(node, (degree.get(node) ?? 0) + 1)
  }
  for (const { trail, target, floor } of entranceCandidates(network)) {
    const level = floor === 'B' ? 0 : Number(floor)
    if (trail.startsWith('W')) {
      // Reviewed approaches can connect multiple doors. Keep the branch as
      // soon as any one of them is reached, even through an intermediate fork.
      branches.set(trail, Math.min(branches.get(trail) ?? level, level))
    } else if (degree.get(target) === 1) {
      // On original through trails, only a dead end belongs to the entrance.
      // Stop at the first junction, including when it joins a different path.
      let node = target
      let previous: string | undefined
      do {
        const edge = walks.edges.find(
          (e) => e.sourceRoute === trail && e.id !== previous && (e.from === node || e.to === node),
        )
        if (!edge) break
        levels.set(edge.id, level)
        previous = edge.id
        node = edge.from === node ? edge.to : edge.from
      } while (degree.get(node) === 2)
    }
  }
  // W29 also forms the northwest arc of the shared turnaround. Only
  // the short strip from the loop to the 10-1300 sill belongs to Floor 1.
  branches.set('W29', 0)
  // Connectors without a door follow the approaches they serve.
  branches.set('W23', branches.get('W16') ?? 1)
  branches.set('W33', branches.get('W27') ?? 2)
  branches.set('W38', branches.get('W34') ?? 1)
  for (const id of outdoorStairs.keys()) branches.set(id, 2)
  const deck = new Set([...northDeck, ...southDeck])
  for (const { id, sourceRoute } of walks.edges) {
    // L11 leaves the shared bus stop walk at n0245. Include its ramp and
    // the short end at L18's junction in the same cut as the deck itself.
    if ((sourceRoute === 'L11' && id !== 'e0234') || id === 'e0298' || deck.has(id)) levels.set(id, 2)
    else if (!levels.has(id)) levels.set(id, branches.get(sourceRoute ?? '') ?? 0)
  }
  return levels
}

/** Consolidate curves only within a floor band. Both map clients can then
 * filter runs and individual hit targets without replacing their sources. */
export function outdoorRuns(
  network: Walking,
  levels: ReadonlyMap<string, number>,
  modeled?: ReadonlyMap<string, unknown>,
) {
  return [...new Set(levels.values())].flatMap((level) => {
    const hidden = new Map(modeled)
    for (const [id, start] of levels) if (start !== level) hidden.set(id, true)
    return pathLines(network, hidden).map((run) => ({ ...run, level }))
  })
}
