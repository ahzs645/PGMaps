import { edgesByPath, linesOf } from './pathEdits'
import type { SnowPlan, SnowPriority, SnowSection } from './pathEditsFile'
import type { IndoorLegendEntry } from './presentation'
import type { Walking, XY } from './walking'

// Which part of a path or road is cleared when. Sections are kept by a route's own points; here they are read as
// one priority for each stretch, which is easier to change and to draw. No DOM.

export const snowPriorities = [1, 2, 3, 4] as const
/** UNBC's own colours for its four plans, dark enough here to stand on the map. The text goes on top of them. */
export const snowColours: Record<SnowPriority, { line: string; text: string }> = {
  1: { line: '#d3203b', text: '#ffffff' },
  2: { line: '#ffb400', text: '#231a00' },
  3: { line: '#15803d', text: '#ffffff' },
  4: { line: '#1d6fd8', text: '#ffffff' },
}
/** What each covers, after UNBC Facilities' lists. */
export const snowCovers: Record<SnowPriority, string> = {
  1: 'Residences, childcare drop-off, Library ramp and stairs, Medical Building and McCaffray Hall south entries',
  2: 'Accessible entries, bus stop to the main entries, parking lot sidewalks, courtyard and Sport Centre walk',
  3: 'Library drop-off and north entry, childcare to Residence 2, bus loop sidewalk to University Way',
  4: 'Remaining accessible doors, sidewalks and walkways, emergency exits and fire lanes',
}
export const snowPage = 'https://www.unbc.ca/facilities/snow-and-ice-removal'

/** The legend's rows for the priorities on the map: `off`, `all` or one of the four. */
export const snowLegend = (shown: string): IndoorLegendEntry[] =>
  snowPriorities
    .filter((p) => shown === 'all' || shown === String(p))
    .map((p) => ({ id: 'snow-' + p, label: 'Snow clearing P' + p, colour: snowColours[p].line, symbol: 'line' }))

/** A point of a path, or a place in a road's or walk's line. */
export type SnowEnd = string | number
type Line = readonly SnowEnd[]
/** One priority, or none, for each stretch of each line. */
export type Spread = (SnowPriority | undefined)[][]

/** The stretches between two points of one line, the short way where it comes past one of them twice. */
function between(line: Line, from: SnowEnd, to: SnowEnd): [number, number] | undefined {
  let best: [number, number] | undefined
  line.forEach((a, i) => {
    if (a !== from) return
    line.forEach((b, j) => {
      const span = Math.abs(j - i)
      if (b === to && span && (!best || span < best[1] - best[0])) best = [Math.min(i, j), Math.max(i, j)]
    })
  })
  return best
}

/** The priority of each stretch. Where two sections cover one, the lower number holds. */
export function spreadOf(lines: readonly Line[], sections: readonly SnowSection[] = []): Spread {
  const spread: Spread = lines.map((line) => line.slice(1).map(() => undefined))
  for (const { priority, from, to } of sections)
    lines.forEach((line, l) => {
      const run = from === undefined || to === undefined ? [0, line.length - 1] : between(line, from, to)
      for (let i = run?.[0] ?? 0; i < (run?.[1] ?? 0); i++)
        spread[l][i] = Math.min(priority, spread[l][i] ?? priority) as SnowPriority
    })
  return spread
}
/** The same as sections, as few as there can be. */
export function sectionsOf(lines: readonly Line[], spread: Spread): SnowSection[] {
  const all = spread.flat()
  if (all.length && all[0] && all.every((p) => p === all[0])) return [{ priority: all[0] }]
  return lines.flatMap((line, l) => {
    const sections: SnowSection[] = []
    let i = 0
    while (i < line.length - 1) {
      const priority = spread[l][i]
      let end = i + 1
      if (priority) {
        while (end < line.length - 1 && spread[l][end] === priority) end++
        // A loop that comes back to a point is two sections, or its ends would name another part of it.
        const named = (to: number) => {
          const run = between(line, line[i], line[to])
          return run?.[0] === i && run[1] === to
        }
        while (end > i + 1 && !named(end)) end--
        sections.push({ priority, from: line[i], to: line[end] })
      }
      i = end
    }
    return sections
  })
}
/** Whether every end of the sections is still a point of the route. */
export const sectionsFit = (lines: readonly Line[], sections: readonly SnowSection[]) =>
  sections.every(
    ({ from, to }) => from === undefined || to === undefined || lines.some((line) => between(line, from, to)),
  )

/**
 * The sections of a route whose line has changed. A stretch that was there keeps its priority. New stretches between
 * two points that were there take what lay between them, mostly. What was carried on past an end has none, unless the
 * whole route has one priority.
 */
export function carriedOver(
  was: readonly Line[],
  sections: readonly SnowSection[],
  now: readonly Line[],
  apart: (a: SnowEnd, b: SnowEnd) => number,
): SnowSection[] {
  if (sections.length === 1 && sections[0].from === undefined) return [...sections]
  const before = spreadOf(was, sections)
  const old = (from: SnowEnd, to: SnowEnd): SnowPriority | undefined => {
    let l = -1
    let run: [number, number] | undefined
    was.forEach((line, k) => {
      const here = between(line, from, to)
      if (here && (!run || here[1] - here[0] < run[1] - run[0])) [l, run] = [k, here]
    })
    if (!run) return undefined
    const metres = new Map<SnowPriority | undefined, number>()
    for (let i = run[0]; i < run[1]; i++) {
      const p = before[l][i]
      metres.set(p, (metres.get(p) ?? 0) + apart(was[l][i], was[l][i + 1]))
    }
    return [...metres].sort(([a, x], [b, y]) => y - x || (a ?? 9) - (b ?? 9))[0][0]
  }
  const there = new Set(was.flat())
  return sectionsOf(
    now,
    now.map((line) => {
      const spread: Spread[number] = []
      let from = 0
      line.forEach((point, i) => {
        if (!i || (!there.has(point) && i < line.length - 1)) return
        const priority = there.has(point) && there.has(line[from]) ? old(line[from], point) : undefined
        while (spread.length < i) spread.push(priority)
        from = i
      })
      return spread
    }),
  )
}

/** The stretches on the shortest way along a route between two of its points, as `line:stretch`. */
export function wayAlong(
  lines: readonly Line[],
  from: SnowEnd,
  to: SnowEnd,
  apart: (a: SnowEnd, b: SnowEnd) => number,
): Set<string> {
  const next = new Map<SnowEnd, { to: SnowEnd; key: string; metres: number }[]>()
  lines.forEach((line, l) =>
    line.slice(1).forEach((b, i) => {
      const a = line[i]
      const metres = apart(a, b)
      const key = l + ':' + i
      next.set(a, [...(next.get(a) ?? []), { to: b, key, metres }])
      next.set(b, [...(next.get(b) ?? []), { to: a, key, metres }])
    }),
  )
  const reached = new Map<SnowEnd, { metres: number; by?: { from: SnowEnd; key: string } }>([[from, { metres: 0 }]])
  const pending = new Set<SnowEnd>([from])
  while (pending.size) {
    const here = [...pending].reduce((a, b) => (reached.get(b)!.metres < reached.get(a)!.metres ? b : a))
    pending.delete(here)
    if (here === to) break
    for (const step of next.get(here) ?? []) {
      const metres = reached.get(here)!.metres + step.metres
      if (metres >= (reached.get(step.to)?.metres ?? Infinity)) continue
      reached.set(step.to, { metres, by: { from: here, key: step.key } })
      pending.add(step.to)
    }
  }
  const way = new Set<string>()
  for (let at = reached.get(to)?.by; at; at = reached.get(at.from)?.by) way.add(at.key)
  return way
}

/** A road as UNBC's vehicle reference has it. It is not edited here, only cleared. */
export type SnowRoad = { id: string; name: string; line: XY[] }
const kinds: Record<string, string> = { parking: 'Parking aisle', service: 'Service road' }
export const readRoads = ({ features }: GeoJSON.FeatureCollection): SnowRoad[] =>
  features.flatMap(({ properties, geometry }) =>
    geometry.type === 'LineString' && typeof properties?.id === 'string'
      ? [
          {
            id: properties.id,
            name: properties.name || kinds[properties.category] || 'Road',
            line: geometry.coordinates.map(([x, y]): XY => [x, y]),
          },
        ]
      : [],
  )
/** Whether a section belongs to a road, whose lines are in a file of their own. */
export const isRoad = (id: string) => /^\d/.test(id)

export type SnowLines = GeoJSON.FeatureCollection<
  GeoJSON.LineString,
  { id: string; name: string; priority: SnowPriority }
>
/**
 * The plan as lines on the map: a path's own drawn line, one feature for each run of one priority. The short links
 * that join two cleared paths are cleared with them, so the line does not stop in between.
 */
export function snowLines(
  { walks, curves, nameOf }: Pick<Walking, 'walks' | 'curves' | 'nameOf'>,
  { walks: extra, sections }: SnowPlan,
  roads: readonly SnowRoad[] = [],
  drawn: (edge: string) => readonly number[][] | undefined = (edge) => curves.get(edge),
): SnowLines {
  const features: SnowLines['features'] = []
  const add = (id: string, name: string, priority: SnowPriority, coordinates: number[][]) =>
    features.push({
      type: 'Feature',
      properties: { id, name, priority },
      geometry: { type: 'LineString', coordinates },
    })
  /** Joins the stretches of one priority. */
  function runs(id: string, name: string, stretches: readonly number[][][], spread: Spread[number]) {
    let line: number[][] = []
    spread.forEach((priority, i) => {
      if (!priority) return
      if (priority !== spread[i - 1]) line = []
      line.push(...(line.length ? stretches[i].slice(1) : stretches[i]))
      if (spread[i + 1] !== priority) add(id, name, priority, line)
    })
  }
  const at = (node: string) => walks.nodes[node]?.coordinate
  const shape = (edge: string, from: string, to: string) => [...(drawn(edge) ?? [at(from), at(to)])] as number[][]
  const byPath = edgesByPath(walks)
  const paths = [...byPath].flatMap(([id, edges]) => {
    if (!sections[id]) return []
    const lines = linesOf(edges)
    const spread = spreadOf(lines, sections[id])
    let first = 0
    return lines.map((line, l) => {
      const own = edges.slice(first, (first += line.length - 1))
      return { id, own, spread: spread[l] }
    })
  })
  // Two paths can share a stretch. It is drawn once, with the lower number.
  const pair = ({ from, to }: { from: string; to: string }) => [from, to].sort().join()
  const least = new Map<string, { priority: SnowPriority; id: string }>()
  const meets = new Map<string, SnowPriority>()
  for (const { id, own, spread } of paths)
    own.forEach((edge, i) => {
      const priority = spread[i]
      if (!priority) return
      if (priority < (least.get(pair(edge))?.priority ?? 9)) least.set(pair(edge), { priority, id })
      for (const node of [edge.from, edge.to]) meets.set(node, Math.min(priority, meets.get(node) ?? 9) as SnowPriority)
    })
  for (const { id, own, spread } of paths)
    runs(
      id,
      nameOf(id),
      own.map((e) => shape(e.id, e.from, e.to)),
      spread.map((priority, i) => (least.get(pair(own[i]))?.id === id ? priority : undefined)),
    )
  for (const { id, from, to, sourceRoute } of walks.edges) {
    const [a, b] = [meets.get(from), meets.get(to)]
    if (!sourceRoute && a && b) add(id, 'Path link', Math.max(a, b) as SnowPriority, shape(id, from, to))
  }
  for (const [id, { name, line }] of Object.entries(extra)) {
    const places = line.map((point) => (typeof point === 'string' ? at(point) : point))
    if (places.some((place) => !place)) continue
    runs(id, name, stretchesOf(places as XY[]), spreadOf([line.map((_, i) => i)], sections[id])[0])
  }
  for (const { id, name, line } of roads)
    if (sections[id]) runs(id, name, stretchesOf(line), spreadOf([line.map((_, i) => i)], sections[id])[0])
  return { type: 'FeatureCollection', features }
}
const stretchesOf = (line: readonly XY[]) => line.slice(1).map((to, i) => [line[i], to])
