import { outdoorStairs, pathLines, terraceWalks } from './campusPaths'
import { entranceCandidates } from './entrances'
import type { OutdoorLine, Overview } from './campusJourney'
import { venueOf, type FloorLine, type DisplayStorey, type Venue } from './mapFloors'
import type { Walking, XY } from './walking'

// Run from the ground to the terrace. The middle of L18 is a shared
// ground walk at J11, so the whole trail cannot have one floor number.
export const northDeck = ['e0301', 'e0300', 'e0299']
export const southDeck = ['e0316', 'e0317', 'e0318']

/** A campus overview and the two independent facilities have no main-building cut. */
export function pathCeiling(storey?: DisplayStorey) {
  return !storey || storey.includes('-') ? 4 : storey === 'B' ? 0 : Number(storey)
}

/** The last of the levels of `outdoorLevels` that shows. The buildings with the raised decks stand whole over the
 * basement, with the paths on them. */
export function pathsShown(storey?: DisplayStorey) {
  return storey === 'B' ? 4 : pathCeiling(storey)
}

export interface DoorJoin {
  threshold: FloorLine
  ground: XY
  active: boolean
}

/** An active route uses the floor of the actual crossing. Ordinary
 * ground walks with no door and the full campus view have no floor cut. */
export function outdoorRoute(
  trip: Overview,
  floors?: Record<Venue, DisplayStorey>,
  step?: number,
  covered: DisplayStorey | null = floors?.main ?? null,
) {
  const shown = (storey: DisplayStorey) => !floors || floors[venueOf(storey)] === storey
  const visible = ({ levels }: OutdoorLine) => !levels.length || levels.some(shown)
  const active = step === undefined ? undefined : trip.sections[step]
  const walks = trip.drawnWalks.filter(visible)
  const section = active && visible(active) ? active.points : undefined
  let groundSection = section
  const joins: DoorJoin[] = []
  const approaches = trip.approaches.filter(visible).map((line) => {
    const { points, passage } = line
    if (!passage || passage.threshold.storey !== covered) return points
    // Once the slab is ready, the floor overlay owns the last exterior leg
    // and the threshold. Draping either on the terrain can fork the route.
    const { threshold, exit } = passage
    const count = threshold.points.length
    const ground = exit ? points.slice(count) : points.slice(0, -count)
    if (!ground.length) return points
    joins.push({ threshold, ground: exit ? ground[0] : ground.at(-1)!, active: active === line })
    if (active === line) groundSection = ground
    return ground
  })
  return {
    paths: [...walks.map(({ points }) => points), ...approaches],
    joins,
    doors: trip.doors.filter(({ storey }) => shown(storey)),
    // FollowCamera still needs the entire step, including the doorway.
    section,
    groundSection,
    start: visible(trip.drawnWalks[0]),
    end: visible(trip.drawnWalks.at(-1)!),
    profile: walks.length > 0,
  }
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
  for (const id of ['W85', 'W86']) branches.set(id, branches.get('W27') ?? 2)
  branches.set('W87', branches.get('W26') ?? 2)
  for (const id of ['W83', 'W84']) branches.set(id, 1)
  branches.set('W38', branches.get('W34') ?? 1)
  for (const id of [...outdoorStairs.keys(), ...terraceWalks]) branches.set(id, 2)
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
