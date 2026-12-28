/**
 * What a road costs a vehicle and how hard it is to drive: seconds for each direction of each road, a
 * route's line, and its stretches rated by grade and surface. Times and ratings are estimates: the
 * network states no speed limits, and its grades come from a terrain model. DOM and network free.
 * Contract: docs/trip-planner.md.
 */
import { arcHead, roadRouteLine, type RoadNetwork } from '@pgmaps/geo-toolkit/calculations'
import { elevationChange, gradeStretches } from '@/lib/routeTools'

/** The classes of `public/data/trip-planner/roads-bc.bin.gz`, with the speed a car keeps on each, km/h. */
export const ROAD_SPEEDS: Readonly<Record<string, number>> = {
  freeway: 98,
  highway: 78,
  arterial: 58,
  collector: 48,
  ramp: 45,
  ferry: 17,
}
/** Bit set on a road with no pavement. */
export const UNPAVED_FLAG = 1
const UNPAVED_SPEED = 0.62
/** Waiting for and loading onto a ferry, seconds: sailings differ, so this is a guess at a typical wait. */
export const FERRY_WAIT_SECONDS = 25 * 60

export type VehicleId = 'car' | 'motorhome' | 'trailer'
export interface Vehicle {
  id: VehicleId
  label: string
  detail: string
  /** Against a car's time on the same road. */
  slower: number
  /** Extra seconds for each metre climbed. */
  climbSeconds: number
  /** The share of its speed it keeps on gravel, against a car's. */
  gravel: number
  /** Grades (rise over run, up or down) from which driving takes some care, is hard, and is severe. */
  breaks: readonly [number, number, number]
}
export const VEHICLES: readonly Vehicle[] = [
  {
    id: 'car',
    label: 'Car or van',
    detail: 'No trailer',
    slower: 1,
    climbSeconds: 0,
    gravel: 1,
    breaks: [0.05, 0.07, 0.09],
  },
  {
    id: 'motorhome',
    label: 'Motorhome',
    detail: '9 m, 6 t',
    slower: 1.06,
    climbSeconds: 0.5,
    gravel: 0.75,
    breaks: [0.04, 0.06, 0.08],
  },
  {
    id: 'trailer',
    label: 'Truck and fifth wheel',
    detail: '16 m, 10 t',
    slower: 1.1,
    climbSeconds: 0.9,
    gravel: 0.7,
    breaks: [0.035, 0.055, 0.075],
  },
]
export const vehicleById = (id: string | null | undefined): Vehicle =>
  VEHICLES.find((vehicle) => vehicle.id === id) ?? VEHICLES[1]

export const RATINGS = ['easy', 'care', 'hard', 'severe'] as const
export type Rating = (typeof RATINGS)[number]
export const RATING_LABELS: Readonly<Record<Rating, string>> = {
  easy: 'Easy',
  care: 'Some care',
  hard: 'Hard',
  severe: 'Severe',
}

/** Seconds along every arc for a vehicle, indexed by arc. */
export function arcSeconds(network: RoadNetwork, vehicle: Vehicle): Float64Array {
  const ferry = network.classes.indexOf('ferry')
  const speeds = network.classes.map((name) => (ROAD_SPEEDS[name] ?? ROAD_SPEEDS.collector) / 3.6)
  const seconds = new Float64Array(network.edgeCount * 2)
  for (let edge = 0; edge < network.edgeCount; edge++) {
    const kind = network.edgeClass[edge]
    const metres = network.edgeLength[edge]
    if (kind === ferry) {
      seconds[edge * 2] = seconds[edge * 2 + 1] = metres / speeds[kind] + FERRY_WAIT_SECONDS
      continue
    }
    const unpaved = network.edgeFlags[edge] & UNPAVED_FLAG
    const flat = (metres / (speeds[kind] * (unpaved ? UNPAVED_SPEED * vehicle.gravel : 1))) * vehicle.slower
    let up = 0
    let down = 0
    if (network.elevations && vehicle.climbSeconds)
      for (let at = network.pointStart[edge] + 1; at < network.pointStart[edge + 1]; at++) {
        const rise = network.elevations[at] - network.elevations[at - 1]
        if (rise > 0) up += rise
        else down -= rise
      }
    seconds[edge * 2] = flat + up * vehicle.climbSeconds
    seconds[edge * 2 + 1] = flat + down * vehicle.climbSeconds
  }
  return seconds
}

export interface RatedStretch {
  rating: Rating
  coordinates: [number, number][]
  metres: number
  /** Signed, over the whole stretch. */
  grade: number
}

export interface PlannedRoute {
  /** The nodes it runs between, and the roads it takes: the same for the same route. */
  key: string
  arcs: number[]
  /** Road names by how far the route follows each, longest first: "Hwy 97", "Hwy 5A". */
  via: string[]
  metres: number
  seconds: number
  climbMetres: number
  steepest: number
  ferry: boolean
  coordinates: [number, number][]
  distances: number[]
  elevations: number[]
  stretches: RatedStretch[]
  /** The hardest class with enough of it to matter (`RATING_MIN_METRES`). */
  rating: Rating
}

/** A grade is read over this much road: the terrain model is too coarse to read it over less. */
export const GRADE_WINDOW_METRES = 1000
/** A stretch shorter than this joins its neighbour, so the line does not flicker between colours. */
const SHORTEST_STRETCH = 800
/** How much of a class a route needs before the whole route is called by it. */
export const RATING_MIN_METRES = 3000

const rank = (rating: Rating) => RATINGS.indexOf(rating)

export function gradeRating(grade: number, vehicle: Vehicle): Rating {
  const steep = Math.abs(grade)
  return RATINGS[vehicle.breaks.filter((limit) => steep >= limit).length]
}

/** Stretches of one rating from the raw grade classes: short ones take the harder neighbour's rating or give way. */
function smooth(runs: { from: number; to: number; rating: Rating }[]) {
  const kept = runs.map((run) => ({ ...run }))
  for (let i = 0; i < kept.length; ) {
    const run = kept[i]
    if (run.to - run.from >= SHORTEST_STRETCH || kept.length === 1) {
      i++
      continue
    }
    const before = kept[i - 1]
    const after = kept[i + 1]
    // Into the neighbour nearest in rating, so one steep corner does not vanish into an easy valley.
    const into =
      !before ||
      (after && Math.abs(rank(after.rating) - rank(run.rating)) < Math.abs(rank(before.rating) - rank(run.rating)))
        ? after
        : before
    if (into === after) after.from = run.from
    else before.to = run.to
    kept.splice(i, 1)
    if (into === before && after && before.rating === after.rating) {
      before.to = after.to
      kept.splice(i, 1)
    }
    i = Math.max(0, i - 1)
  }
  return kept
}

/** The part of a line between two distances along it, its cut ends interpolated. */
export function lineBetween(
  coordinates: readonly [number, number][],
  distances: readonly number[],
  from: number,
  to: number,
): [number, number][] {
  const at = (target: number): [number, number] => {
    let i = distances.findIndex((d) => d >= target)
    if (i < 0) i = distances.length - 1
    if (i === 0) return coordinates[0]
    const run = distances[i] - distances[i - 1]
    const t = run > 0 ? (target - distances[i - 1]) / run : 1
    const [a, b] = [coordinates[i - 1], coordinates[i]]
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
  }
  return [at(from), ...coordinates.filter((_, i) => distances[i] > from && distances[i] < to), at(to)]
}

/** Everything the planner shows about a route: its line, time, climb, and how hard each part is. */
export function planRoute(
  network: RoadNetwork,
  arcs: number[],
  seconds: ArrayLike<number>,
  vehicle: Vehicle,
): PlannedRoute {
  const line = roadRouteLine(network, arcs)
  const elevations = line.elevations ?? line.distances.map(() => 0)
  const ferryClass = network.classes.indexOf('ferry')
  const byName = new Map<string, number>()
  // Where along the route the ground is water or gravel, which the grade does not say.
  const surfaces: { to: number; ferry: boolean; unpaved: boolean }[] = []
  let metres = 0
  let time = 0
  let ferry = false
  for (const arc of arcs) {
    const edge = arc >> 1
    const name = network.names[network.edgeName[edge]]
    metres += network.edgeLength[edge]
    time += seconds[arc]
    if (name) byName.set(name, (byName.get(name) ?? 0) + network.edgeLength[edge])
    const water = network.edgeClass[edge] === ferryClass
    ferry ||= water
    surfaces.push({ to: metres, ferry: water, unpaved: (network.edgeFlags[edge] & UNPAVED_FLAG) !== 0 })
  }
  let surface = 0
  const { segments, steepestGrade } = gradeStretches(
    line.distances,
    elevations,
    GRADE_WINDOW_METRES,
    (grade, middle) => {
      while (surface < surfaces.length - 1 && surfaces[surface].to < middle) surface++
      const here = surfaces[surface]
      if (here?.ferry) return 'easy' as Rating
      const rating = gradeRating(grade, vehicle)
      return here?.unpaved && rating === 'easy' ? ('care' as Rating) : rating
    },
  )
  const stretches = smooth(segments.map((s) => ({ from: s.fromMetres, to: s.toMetres, rating: s.gradeClass }))).map(
    ({ from, to, rating }): RatedStretch => ({
      rating,
      coordinates: lineBetween(line.coordinates, line.distances, from, to),
      metres: to - from,
      grade: 0,
    }),
  )
  let start = 0
  for (const stretch of stretches) {
    const heightAt = (d: number) => {
      const i = Math.max(
        1,
        line.distances.findIndex((x) => x >= d),
      )
      const run = line.distances[i] - line.distances[i - 1]
      return (
        elevations[i - 1] + (run > 0 ? ((d - line.distances[i - 1]) / run) * (elevations[i] - elevations[i - 1]) : 0)
      )
    }
    const end = Math.min(start + stretch.metres, line.distances.at(-1) ?? 0)
    stretch.grade = stretch.metres > 0 ? (heightAt(end) - heightAt(start)) / stretch.metres : 0
    start += stretch.metres
  }
  const rating =
    [...RATINGS]
      .reverse()
      .find(
        (kind) =>
          stretches.filter((s) => rank(s.rating) >= rank(kind)).reduce((sum, s) => sum + s.metres, 0) >=
          Math.min(RATING_MIN_METRES, metres),
      ) ?? 'easy'
  return {
    key: arcs.length ? `${arcs[0]}-${arcs[arcs.length - 1]}-${arcs.length}-${Math.round(metres)}` : 'none',
    arcs,
    // A name for a few hundred metres of ramp says nothing about the way.
    via: [...byName]
      .filter(([, length]) => length >= metres * 0.06)
      .sort((a, b) => b[1] - a[1])
      .map(([name]) => name),
    metres,
    seconds: time,
    climbMetres: elevationChange(line.distances, elevations).gainMetres,
    steepest: steepestGrade,
    ferry,
    coordinates: line.coordinates,
    distances: line.distances,
    elevations,
    stretches,
    rating,
  }
}

/** How two routes between the same places differ in a few words: the roads one takes that the others do not. */
export function routeLabel(route: PlannedRoute, others: readonly PlannedRoute[]): string {
  const own = route.via.filter((name) => !others.every((other) => other === route || other.via.includes(name)))
  const names = (own.length ? own : route.via).slice(0, 2)
  return names.length ? names.join(' and ') : 'Local roads'
}

/** Every stretch of highway at least `from` steep, for the Steep grades layer. */
export function steepRoads(network: RoadNetwork, from: number): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  const features: GeoJSON.Feature<GeoJSON.LineString>[] = []
  const wanted = new Set(['freeway', 'highway', 'arterial'].map((name) => network.classes.indexOf(name)))
  const seen = new Uint8Array(network.edgeCount)
  // Followed on through junctions where nothing else about the road changes, so a hill cut into short
  // roads is read over its whole length.
  const onward = (arc: number): number => {
    const node = arcHead(network, arc)
    const edge = arc >> 1
    for (let i = network.arcStart[node]; i < network.arcStart[node + 1]; i++) {
      const next = network.arcs[i]
      const other = next >> 1
      if (
        other !== edge &&
        !seen[other] &&
        network.edgeName[other] === network.edgeName[edge] &&
        network.edgeClass[other] === network.edgeClass[edge]
      )
        return next
    }
    return -1
  }
  for (let edge = 0; edge < network.edgeCount; edge++) {
    if (seen[edge] || !wanted.has(network.edgeClass[edge])) continue
    const arcs = [edge * 2]
    seen[edge] = 1
    for (let next = onward(arcs[0]); next >= 0; next = onward(next)) {
      arcs.push(next)
      seen[next >> 1] = 1
    }
    for (let back = onward(arcs[0] ^ 1); back >= 0; back = onward(back)) {
      arcs.unshift(back ^ 1)
      seen[back >> 1] = 1
    }
    const line = roadRouteLine(network, arcs)
    if (!line.elevations || (line.distances.at(-1) ?? 0) < GRADE_WINDOW_METRES) continue
    const steps = [from, from + 0.02, from + 0.04]
    const { segments } = gradeStretches(
      line.distances,
      line.elevations,
      GRADE_WINDOW_METRES,
      (grade) => steps.filter((step) => Math.abs(grade) >= step).length,
    )
    for (const segment of segments) {
      if (!segment.gradeClass || segment.toMetres - segment.fromMetres < 300) continue
      features.push({
        type: 'Feature',
        properties: {
          id: features.length,
          step: segment.gradeClass,
          percent: Math.max(Math.round(Math.abs(segment.grade) * 100), Math.round(steps[segment.gradeClass - 1] * 100)),
          metres: Math.round(segment.toMetres - segment.fromMetres),
          name: network.names[network.edgeName[arcs[0] >> 1]],
        },
        geometry: {
          type: 'LineString',
          coordinates: lineBetween(line.coordinates, line.distances, segment.fromMetres, segment.toMetres),
        },
      })
    }
  }
  return { type: 'FeatureCollection', features }
}
