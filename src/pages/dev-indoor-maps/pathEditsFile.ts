// The file alone, without the map: the local server reads and writes it too.
type XY = [number, number]

/** What can be said of a path besides its line. Stairs and roads carry a warning in directions. */
export type PathKind = 'stairs' | 'road'
export type PathEdit = {
  name?: string
  kind?: PathKind
  /** Left out of the map and of directions, with its line kept for later. */
  closed?: true
  note?: string
  /** The points it runs through, in order. A path with a piece cut out has two lines. */
  lines?: string[][]
}
/**
 * Where a door meets the paths. A reviewed door only says which point it meets now. A new one also
 * says where it is: the room's own stop on the indoor map and the doorway, in the drawing's metres.
 */
export type DoorLink = { to: string; floor?: DoorFloor; at?: XY; door?: XY }
export type DoorFloor = 'B' | '1' | '2' | '3' | '4'
/** UNBC's four snow clearing priorities. Lower numbers are cleared first. */
export type SnowPriority = 1 | 2 | 3 | 4
/**
 * The part of a route with one priority, or all of it when it has no ends. A path's ends are points of it, so the
 * section moves with them. A road's and a walk's are places in its line, counted from 0.
 */
export type SnowSection = { priority: SnowPriority; from?: string | number; to?: string | number }
/** A walk that is cleared but is not one of the paths. A point of a path in its line joins it to that path. */
export type SnowWalk = { name: string; line: (string | XY)[] }
/** Sections by path, road or walk, in the order they run. */
export type SnowPlan = { walks: Record<string, SnowWalk>; sections: Record<string, SnowSection[]> }
/**
 * path-edits.json: the changes made with the path editor, over campus-paths.json. Paths meet only
 * where they share a point. A crossing in the drawing is not a junction.
 */
export type PathEdits = {
  version: 1
  /** The trail file's own digest, as in campus-paths.json. */
  trails: string
  /** New points, and points of the reviewed paths that moved. */
  points: Record<string, XY>
  /** By path. Null takes a path out. */
  paths: Record<string, PathEdit | null>
  /** By room number. Null leaves a reviewed door out of directions. */
  doors?: Record<string, DoorLink | null>
  /** Not a change to the paths but the whole plan: scripts/indoor-maps/snow_routes.py starts it. */
  snow?: SnowPlan
}
export const emptyEdits = (trails: string): PathEdits => ({ version: 1, trails, points: {}, paths: {} })

/** The file as it is saved: paths and points in order, so a small change is a small difference. */
export function formatEdits({ trails, points, paths, doors, snow }: PathEdits) {
  const sorted = <T>(record: Record<string, T>) =>
    Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b)))
  const file: PathEdits = { version: 1, trails, points: sorted(points), paths: sorted(paths) }
  if (doors && Object.keys(doors).length) file.doors = sorted(doors)
  if (snow) file.snow = { walks: sorted(snow.walks), sections: sorted(snow.sections) }
  const one = (inside: string) => inside.replace(/\n\s+/g, ' ')
  // A coordinate, a run of points and a section on one line each.
  return (
    JSON.stringify(file, null, 2)
      .replace(/\[\n\s+(?=[-\d"])([^[\]]*?)\n\s+\]/g, (_, inside: string) => '[' + one(inside) + ']')
      .replace(/\{\n\s+("priority"[^{}]*?)\n\s+\}/g, (_, inside: string) => '{ ' + one(inside) + ' }') + '\n'
  )
}

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const point = (value: unknown): value is XY =>
  Array.isArray(value) && value.length === 2 && value.every((n) => typeof n === 'number' && Number.isFinite(n))
const isFloor = (value: unknown): value is DoorFloor => ['B', '1', '2', '3', '4'].includes(value as string)
const isPriority = (value: unknown): value is SnowPriority => [1, 2, 3, 4].includes(value as number)
const isNode = (value: unknown): value is string => typeof value === 'string' && /^n\d{4}$/.test(value)
function readSnow(value: unknown): SnowPlan | undefined {
  if (!record(value) || !record(value.walks) || !record(value.sections)) return
  const walks: SnowPlan['walks'] = {}
  for (const [id, walk] of Object.entries(value.walks)) {
    if (!/^S\d{2}$/.test(id) || !record(walk) || typeof walk.name !== 'string') return
    const { name, line } = walk
    if (!Array.isArray(line) || line.length < 2 || !line.every((at) => isNode(at) || point(at))) return
    walks[id] = { name, line: (line as (string | XY)[]).map((at) => (typeof at === 'string' ? at : [at[0], at[1]])) }
  }
  const sections: SnowPlan['sections'] = {}
  for (const [id, list] of Object.entries(value.sections)) {
    // A path's sections end at its points, a road's and a walk's at places in the line.
    const byPoint = !(id in walks) && /^[A-Z]\d{2,3}$/.test(id)
    if (!(byPoint || id in walks || /^\d+-\d+$/.test(id)) || !Array.isArray(list) || !list.length) return
    const end = (at: unknown): at is string | number =>
      byPoint ? isNode(at) : typeof at === 'number' && Number.isInteger(at) && at >= 0
    const read: SnowSection[] = []
    for (const section of list) {
      if (!record(section) || !isPriority(section.priority)) return
      const { priority, from, to } = section
      if (from === undefined && to === undefined) read.push({ priority })
      else if (end(from) && end(to)) read.push({ priority, from, to })
      else return
    }
    sections[id] = read
  }
  return { walks, sections }
}
/** The file, or nothing if it is something else. Anything it does not know is dropped. */
export function readEdits(value: unknown): PathEdits | undefined {
  if (!record(value) || value.version !== 1 || typeof value.trails !== 'string') return
  if (!record(value.points) || !record(value.paths)) return
  const points: PathEdits['points'] = {}
  for (const [id, at] of Object.entries(value.points)) {
    if (!/^n\d{4}$/.test(id) || !point(at)) return
    points[id] = [at[0], at[1]]
  }
  const paths: PathEdits['paths'] = {}
  for (const [id, edit] of Object.entries(value.paths)) {
    if (!/^[A-Z]\d{2,3}$/.test(id)) return
    if (edit === null) {
      paths[id] = null
      continue
    }
    if (!record(edit)) return
    const { name, kind, closed, note, lines } = edit
    if (
      lines !== undefined &&
      !(
        Array.isArray(lines) &&
        lines.length > 0 &&
        lines.every((l) => Array.isArray(l) && l.length > 1 && l.every((n) => typeof n === 'string'))
      )
    )
      return
    paths[id] = {
      ...(typeof name === 'string' ? { name } : {}),
      ...(kind === 'stairs' || kind === 'road' ? { kind } : {}),
      ...(closed === true ? { closed } : {}),
      ...(typeof note === 'string' ? { note } : {}),
      ...(lines ? { lines: lines as string[][] } : {}),
    }
  }
  const doors: NonNullable<PathEdits['doors']> = {}
  if (value.doors !== undefined && !record(value.doors)) return
  for (const [room, link] of Object.entries(value.doors ?? {})) {
    if (!/^\d\d-[\w.-]{1,12}( \w{1,12})?$/.test(room)) return
    if (link === null) {
      doors[room] = null
      continue
    }
    if (!record(link) || typeof link.to !== 'string' || !/^n\d{4}$/.test(link.to)) return
    const { to, floor, at, door } = link
    if (floor === undefined && at === undefined && door === undefined) doors[room] = { to }
    else if (isFloor(floor) && point(at) && point(door))
      doors[room] = { to, floor, at: [at[0], at[1]], door: [door[0], door[1]] }
    else return
  }
  const snow = value.snow === undefined ? undefined : readSnow(value.snow)
  if (value.snow !== undefined && !snow) return
  return {
    version: 1,
    trails: value.trails,
    points,
    paths,
    ...(Object.keys(doors).length ? { doors } : {}),
    ...(snow ? { snow } : {}),
  }
}
