/** One winter trail list from the two surveys. Neither a crossing nor a reused way ID is a join. */
import RBush, { type BBox } from 'rbush'
import { groundMetres, type GroundPoint } from '@/lib/geo/terrainFraming'
import type { NordicReport, NordicTrail } from './nordicPulse'
import type { SkiHill, SkiRun } from './skiHill'

type Part = SkiRun['parts'][number]
type Point = GroundPoint

const same = (a: Point, b: Point) => a[0] === b[0] && a[1] === b[1]
const length = (line: Point[]) => line.reduce((sum, p, i) => sum + (i ? groundMetres(line[i - 1], p) : 0), 0)
const nameKey = (name: string | null) =>
  (name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .replace(/^dogsears$/, 'dogsear')

/** The report orders its profile. A gap stays a gap, even if another mapped path is nearby. */
function reportedProfile(trail: NordicTrail) {
  const points: Point[] = []
  for (const { line } of trail.parts) {
    const end = points.at(-1)
    if (end && !same(end, line[0])) return null
    points.push(...line.slice(end ? 1 : 0))
  }
  return points
}

/** Join exact OSM endpoints in either direction for the chart only. At a fork take no
 * guessed turn. Show the longest continuous chain and keep all branches on the map. */
function mappedProfile(parts: Part[]) {
  const ends = parts.flatMap(({ line }) => [line[0], line.at(-1)!])
  const remaining = new Set(parts)
  let best: Point[] = []
  for (const seed of remaining) {
    remaining.delete(seed)
    const line = [...seed.line]
    for (let side = 0; side < 2; side++) {
      line.reverse()
      while (remaining.size) {
        const end = line.at(-1)!
        if (ends.filter((p) => same(p, end)).length !== 2) break
        const part = [...remaining].find((p) => same(end, p.line[0]) || same(end, p.line.at(-1)!))
        if (!part) break
        remaining.delete(part)
        const chain = same(end, part.line[0]) ? part.line : [...part.line].reverse()
        line.push(...chain.slice(1))
      }
    }
    if (length(line) > length(best)) best = line
  }
  return best
}

interface Edge extends BBox {
  x: number
  y: number
  dx: number
  dy: number
  way: number
  name: string
  id: string
}

/** Compare in local metres. A related line can be offset by the difference between surveys.
 * Differently named ways without a shared ID have to coincide much more closely. */
const RELATED_M = 16
const UNRELATED_M = 3
const STEP_M = 6
const NORTH = 111195
const east = (latitude: number) => NORTH * Math.cos((latitude * Math.PI) / 180)

function traceIndex(trails: NordicTrail[], scale: number) {
  const edges: Edge[] = []
  for (const trail of trails) {
    const name = nameKey(trail.name)
    for (const { way, line } of trail.parts) {
      for (let i = 1; i < line.length; i++) {
        const x = line[i - 1][0] * scale,
          y = line[i - 1][1] * NORTH
        const u = line[i][0] * scale,
          v = line[i][1] * NORTH
        if (x === u && y === v) continue
        edges.push({
          x,
          y,
          dx: u - x,
          dy: v - y,
          way,
          name,
          id: trail.id,
          minX: Math.min(x, u),
          minY: Math.min(y, v),
          maxX: Math.max(x, u),
          maxY: Math.max(y, v),
        })
      }
    }
  }
  return new RBush<Edge>().load(edges)
}

function matchingEdge(index: RBush<Edge>, name: string, way: number, x: number, y: number, dx: number, dy: number) {
  const near = index.search({ minX: x - RELATED_M, minY: y - RELATED_M, maxX: x + RELATED_M, maxY: y + RELATED_M })
  let best = Infinity
  let id: string | undefined
  for (const e of near) {
    const size = e.dx ** 2 + e.dy ** 2
    // Parallel in either direction, within 45 degrees. Do not cut an OSM line at a crossing.
    if ((dx * e.dx + dy * e.dy) ** 2 < 0.5 * size * (dx ** 2 + dy ** 2)) continue
    const projection = ((x - e.x) * e.dx + (y - e.y) * e.dy) / size
    const t = Math.max(0, Math.min(1, projection))
    // At a junction, a line continuing beyond the last observation is still unreported.
    if ((projection - t) ** 2 * size > UNRELATED_M ** 2) continue
    const distance = Math.hypot(x - e.x - t * e.dx, y - e.y - t * e.dy)
    const radius = name === e.name || way === e.way ? RELATED_M : UNRELATED_M
    if (distance <= radius && distance < best) {
      best = distance
      id = e.id
    }
  }
  return id
}

/** A long OSM way may include a reported section, an extra tail, or several differently
 * named sections. Only cut where the surveys part. Keep original vertices between cuts. */
function unmatched(part: Part, name: string, index: RBush<Edge>, scale: number) {
  const { line, way } = part
  const spans: Array<{ covered: boolean; metres: number; line: Point[] }> = []
  const matches = new Map<string, number>()
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i]
    const dx = (b[0] - a[0]) * scale,
      dy = (b[1] - a[1]) * NORTH
    const metres = Math.hypot(dx, dy)
    const count = Math.ceil(metres / STEP_M)
    for (let j = 0; j < count; j++) {
      const mid = (j + 0.5) / count
      const id = matchingEdge(index, name, way, a[0] * scale + mid * dx, a[1] * NORTH + mid * dy, dx, dy)
      if (id) matches.set(id, (matches.get(id) ?? 0) + metres / count)
      let span = spans.at(-1)
      if (!span || span.covered !== !!id) {
        const t = j / count
        const cut: Point = j === 0 ? a : [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2])]
        if (j) span?.line.push(cut)
        span = { covered: !!id, metres: 0, line: [cut] }
        spans.push(span)
      }
      span.metres += metres / count
      if (j + 1 === count) span.line.push(b)
    }
  }
  const owner = [...matches].sort((a, b) => b[1] - a[1])[0]?.[0]
  const covered = [...matches.values()].reduce((a, b) => a + b, 0)
  // A few metres at the junction are not a shared route. Likewise, a short offset
  // in the middle of two otherwise identical surveys does not make a new spur.
  const total = length(line)
  if (!owner || covered < Math.min(42, total * 0.7)) return { extra: [part], owner: undefined }
  const minimum = Math.min(24, total / 4)
  const extra = spans
    .filter((s, i) => {
      const internal = i > 0 && i < spans.length - 1
      return !s.covered && s.metres >= (internal ? Math.max(minimum, total * 0.02) : minimum)
    })
    .map((s) => ({ ...part, line: s.line }))
  return { extra, owner }
}

function reportedRun(trail: NordicTrail): SkiRun {
  return {
    id: trail.id,
    name: trail.name,
    nordicTrail: trail,
    slow: false,
    park: false,
    gladed: false,
    groomed: null,
    lengthM: trail.distance,
    topM: trail.high,
    bottomM: trail.low,
    dropM: trail.high - trail.low,
    averageGrade: 0,
    steepestGrade: null,
    profile: reportedProfile(trail),
    parts: trail.parts.map(({ way, line, groomed, trackset }) => ({
      way,
      line,
      rating: trail.rating,
      conditions: { groomed, trackset, status: trail.status },
    })),
  }
}

/** The profile may leave out entire branches. Only carry the club's *own* section
 * observations onto OSM when every missing ID and name agrees and those branches
 * account for the missing distance. A name or a nearby line alone cannot do this. */
function reportedBranches(hill: SkiHill, runs: SkiRun[]) {
  const osm = new Map(
    hill.runs.flatMap((run) => run.parts.map((p) => [p.way, { name: nameKey(run.name), part: p }] as const)),
  )
  const claimed = new Set(runs.flatMap((run) => run.parts.map((p) => p.way)))
  const links = new Map<number, string>()
  for (const run of runs) {
    const trail = run.nordicTrail!
    if (!trail.untraced?.length || !trail.parts.length) continue
    const branches: Part[] = []
    for (const { way, groomed, trackset } of trail.untraced) {
      const match = osm.get(way)
      if (!match || claimed.has(way) || match.name !== nameKey(trail.name)) break
      branches.push({ ...match.part, conditions: { groomed, trackset, status: trail.status } })
    }
    if (branches.length !== trail.untraced.length) continue
    const missing = trail.distance - trail.parts.reduce((sum, p) => sum + length(p.line), 0)
    const mapped = branches.reduce((sum, p) => sum + length(p.line), 0)
    if (Math.abs(mapped - missing) > Math.max(3, missing * 0.02)) continue
    run.parts.push(...branches)
    for (const p of branches) {
      claimed.add(p.way)
      links.set(p.way, trail.id)
    }
  }
  return links
}

/** A named route can reuse trails, including a short OSM connector. Draw its own
 * referenced lines only on selection. Keep the elevation chart on the supplied trace. */
function reportedRoutes(trails: NordicTrail[], runs: SkiRun[]) {
  const parts = runs.flatMap((run) => run.parts)
  const reported = new Map(parts.filter((p) => p.conditions).map((p) => [p.way, p]))
  return trails
    .filter((t) => t.route && t.parts.length)
    .map((trail) => {
      const route = reportedRun(trail)
      const refs = new Set(trail.untraced?.map((p) => p.way))
      for (const way of refs) {
        const part = reported.get(way)
        if (part) route.parts.push(part)
      }
      // OSM coordinates can differ from the club's rounded endpoints by centimetres.
      const ends = route.parts.flatMap((p) => [p.line[0], p.line.at(-1)!])
      let remaining = trail.distance - route.parts.reduce((s, p) => s + length(p.line), 0)
      for (const part of parts) {
        if (!refs.has(part.way) || reported.has(part.way)) continue
        const metres = length(part.line)
        if (metres > remaining + 1) continue
        if (!ends.some((p) => groundMetres(p, part.line[0]) < 1 || groundMetres(p, part.line.at(-1)!) < 1)) continue
        route.parts.push(part)
        remaining -= metres
      }
      return route
    })
}

/** The painted map, poster and summer keep the original hill. Only explicitly
 * identified sections carry ages. Proximity removes duplicate geometry only. */
export function nordicTrails(hill: SkiHill, report: NordicReport | null): SkiHill {
  if (hill.season || !hill.nordic) return hill
  const trails = report?.trails.filter((trail) => !trail.route) ?? []
  const runs = trails.map(reportedRun)
  const branches = reportedBranches(hill, runs)
  const named = new Map(runs.map((run) => [nameKey(run.name), run]))
  const aliases = new Map<string, string>()
  const scale = east(hill.boundary[0][1])
  const index = traceIndex(trails, scale)
  for (const section of hill.runs) {
    const name = nameKey(section.name)
    let run = name ? named.get(name) : undefined
    for (const part of section.parts) {
      const branch = branches.get(part.way)
      if (branch) {
        aliases.set(section.id, branch)
        continue
      }
      const { extra, owner } = report?.total ? unmatched(part, name, index, scale) : { extra: [part], owner: undefined }
      if (extra.length) {
        if (!run) {
          run = { ...section, parts: [] }
          runs.push(run)
          if (name) named.set(name, run)
        }
        for (const piece of extra) {
          // The supplied Larch example has a whole-trail status but no section dates.
          if (run.nordicTrail && !report?.total)
            run.parts.push({
              ...piece,
              conditions: { status: run.nordicTrail.status, groomed: 'unknown', trackset: 'unknown' },
            })
          else run.parts.push(piece)
        }
      }
      const id = extra.length ? run?.id : owner
      if (id) aliases.set(section.id, id)
    }
  }
  const mapped = runs.filter((run) => run.parts.length)
  for (const run of mapped) {
    const extra = run.parts.filter((p) => !p.conditions)
    const osmLength = extra.reduce((total, p) => total + length(p.line), 0)
    if (!run.nordicTrail?.parts.length) run.profile = mappedProfile(run.parts)
    if (run.nordicTrail) {
      run.osmExtraM = osmLength
    } else {
      const heights = extra.flatMap((p) => p.line.map((point) => point[2]))
      run.lengthM = Math.round(osmLength)
      run.topM = Math.max(...heights)
      run.bottomM = Math.min(...heights)
      run.dropM = run.topM - run.bottomM
    }
  }
  mapped.sort((a, b) => (!a.name ? (b.name ? 1 : 0) : b.name ? a.name.localeCompare(b.name, 'en-CA') : -1))
  // Routes overlap the named trails. Only a selected route gets a stroke, on the shared route layer.
  const routes = report ? reportedRoutes(report.trails, mapped) : undefined
  return {
    ...hill,
    nordicReport: report ?? undefined,
    nordicWays: aliases,
    nordicRoutes: routes,
    runs: mapped,
  }
}
