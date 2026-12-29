import type { SnowPlan, SnowPriority, SnowSection, PathEdits } from './pathEditsFile'
import { allPaths, apart, pathLinesNow, placeOf, type PathDesk } from './pathDraft'
import { carriedOver, isRoad, sectionsOf, spreadOf, wayAlong, type SnowEnd } from './snow'
import type { XY } from './walking'

// Setting the snow clearing priority of a path, a road or a walk, or a section of one. No DOM.

/** Something that can have a priority. Only a path's line is edited; a road and a walk are there to be cleared. */
export type SnowRoute = { id: string; name: string; kind: 'Path' | 'Road' | 'Walk'; lines: SnowEnd[][] }

const places = (length: number) => [Array.from({ length }, (_, i) => i)]
export function snowRoute(desk: PathDesk, id: string, nameOf: (id: string) => string): SnowRoute | undefined {
  const walk = desk.edits.snow?.walks[id]
  if (walk) return { id, name: walk.name, kind: 'Walk', lines: places(walk.line.length) }
  const road = isRoad(id) ? desk.roads?.find((r) => r.id === id) : undefined
  if (road) return { id, name: road.name, kind: 'Road', lines: places(road.line.length) }
  const lines = isRoad(id) ? [] : pathLinesNow(desk, id)
  return lines.length ? { id, name: nameOf(id), kind: 'Path', lines } : undefined
}
/** Every path, then the other walks, then the roads. */
export const snowRoutes = (desk: PathDesk, nameOf: (id: string) => string): SnowRoute[] =>
  [...allPaths(desk), ...Object.keys(desk.edits.snow?.walks ?? {}), ...(desk.roads ?? []).map((r) => r.id)].flatMap(
    (id) => snowRoute(desk, id, nameOf) ?? [],
  )

/** What a path, a road or a walk is called. */
export const snowName = (desk: PathDesk, id: string, nameOf: (id: string) => string) =>
  desk.edits.snow?.walks[id]?.name ?? desk.roads?.find((r) => r.id === id)?.name ?? nameOf(id)

/** Where a point of a route is. */
export function endPlace(desk: PathDesk, id: string, end: SnowEnd): XY | undefined {
  if (typeof end === 'string') return placeOf(desk, end)
  const at = desk.edits.snow?.walks[id]?.line[end] ?? desk.roads?.find((r) => r.id === id)?.line[end]
  return typeof at === 'string' ? placeOf(desk, at) : at
}
const measure = (desk: PathDesk, id: string) => (a: SnowEnd, b: SnowEnd) => {
  const [from, to] = [endPlace(desk, id, a), endPlace(desk, id, b)]
  return from && to ? apart(desk, from, to) : 0
}
export const snowOf = (desk: PathDesk, id: string): SnowSection[] => desk.edits.snow?.sections[id] ?? []
export type SnowSpan = { from: SnowEnd; to: SnowEnd }
/** The one priority a route or a section of it has, nothing for none, or `mixed`. */
export function spanSnow(
  desk: PathDesk,
  { id, lines }: SnowRoute,
  span?: SnowSpan,
): SnowPriority | 'mixed' | undefined {
  const way = span && wayAlong(lines, span.from, span.to, measure(desk, id))
  const [first, ...rest] = spreadOf(lines, snowOf(desk, id)).flatMap((line, l) =>
    line.filter((_, i) => !way || way.has(l + ':' + i)),
  )
  return rest.every((p) => p === first) ? first : 'mixed'
}

function withSections(desk: PathDesk, id: string, own: SnowSection[]): PathEdits {
  const { walks, sections }: SnowPlan = desk.edits.snow ?? { walks: {}, sections: {} }
  const next = { ...sections }
  if (own.length) next[id] = own
  else delete next[id]
  if (JSON.stringify(own) === JSON.stringify(sections[id] ?? [])) return desk.edits
  return { ...desk.edits, snow: { walks, sections: next } }
}
/** Sets the priority of a route, or of the shortest way along it between two of its points. */
export function setSnow(desk: PathDesk, route: SnowRoute, priority?: SnowPriority, span?: SnowSpan): PathEdits {
  const { id, lines } = route
  const way = span && wayAlong(lines, span.from, span.to, measure(desk, id))
  if (way && !way.size) return desk.edits
  const spread = spreadOf(lines, snowOf(desk, id)).map((line, l) =>
    line.map((p, i) => (!way || way.has(l + ':' + i) ? priority : p)),
  )
  return withSections(desk, id, sectionsOf(lines, spread))
}
/** The same for several paths, as one change. */
export const setSnowMany = (desk: PathDesk, ids: readonly string[], priority?: SnowPriority): PathEdits =>
  ids.reduce((edits, id) => {
    const now = { ...desk, edits }
    const route = snowRoute(now, id, String)
    return route ? setSnow(now, route, priority) : edits
  }, desk.edits)

/** The line of a section on the map, for each line of the route it runs along. */
export function spanLines(desk: PathDesk, { id, lines }: SnowRoute, span?: Partial<SnowSpan>): XY[][] {
  const { from, to } = span ?? {}
  const way = from !== undefined && to !== undefined ? wayAlong(lines, from, to, measure(desk, id)) : undefined
  return lines.flatMap((line, l) => {
    const runs: XY[][] = []
    line.slice(1).forEach((end, i) => {
      if (way && !way.has(l + ':' + i)) return
      const [a, b] = [endPlace(desk, id, line[i]), endPlace(desk, id, end)]
      if (!a || !b) return
      if (i && runs.at(-1)?.at(-1) === a) runs.at(-1)!.push(b)
      else runs.push([a, b])
    })
    return runs
  })
}
export const spanMetres = (desk: PathDesk, route: SnowRoute, span?: SnowSpan) =>
  spanLines(desk, route, span).reduce(
    (sum, line) => sum + line.slice(1).reduce((s, to, i) => s + apart(desk, line[i], to), 0),
    0,
  )
/** The points of a route with how far along it each is, to choose from a list. */
export function snowPoints(desk: PathDesk, { id, lines }: SnowRoute): { end: SnowEnd; metres: number }[] {
  const seen = new Set<SnowEnd>()
  const step = measure(desk, id)
  return lines.flatMap((line) => {
    let metres = 0
    return line.flatMap((end, i) => {
      if (i) metres += step(line[i - 1], end)
      if (seen.has(end)) return []
      seen.add(end)
      return [{ end, metres }]
    })
  })
}

/** The routes whose snow clearing differs from another version's. */
export function differentSnow(edits: PathEdits, other: PathEdits): string[] {
  const [a, b] = [edits.snow, other.snow]
  if (a === b) return []
  const keys = (part: keyof SnowPlan) => [...Object.keys(a?.[part] ?? {}), ...Object.keys(b?.[part] ?? {})]
  const same = (part: keyof SnowPlan, id: string) => JSON.stringify(a?.[part][id]) === JSON.stringify(b?.[part][id])
  return [...new Set([...keys('sections'), ...keys('walks')])].filter(
    (id) => !same('sections', id) || !same('walks', id),
  )
}
/** Puts one route's priorities back as they are in the project, on the line it has now. */
export function revertSnow(desk: PathDesk, file: PathEdits, id: string): PathEdits {
  const was = file.snow?.sections[id] ?? []
  const now = { ...desk, edits: { ...desk.edits } }
  const walk = file.snow?.walks[id]
  if (walk) now.edits.snow = { sections: {}, ...desk.edits.snow, walks: { ...desk.edits.snow?.walks, [id]: walk } }
  if (walk || isRoad(id)) return withSections(now, id, was)
  const there = { ...desk, edits: file }
  const lines = pathLinesNow(desk, id)
  const own = lines.length
    ? carriedOver(pathLinesNow(there, id), was, lines, (a, b) =>
        apart(
          desk,
          placeOf(there, String(a)) ?? placeOf(desk, String(a))!,
          placeOf(there, String(b)) ?? placeOf(desk, String(b))!,
        ),
      )
    : was
  return withSections(now, id, own)
}
