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
}
export const emptyEdits = (trails: string): PathEdits => ({ version: 1, trails, points: {}, paths: {} })

/** The file as it is saved: paths and points in order, so a small change is a small difference. */
export function formatEdits({ trails, points, paths, doors }: PathEdits) {
  const sorted = <T>(record: Record<string, T>) =>
    Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b)))
  const file: PathEdits = { version: 1, trails, points: sorted(points), paths: sorted(paths) }
  if (doors && Object.keys(doors).length) file.doors = sorted(doors)
  // A coordinate, and a run of points, on one line each.
  return (
    JSON.stringify(file, null, 2).replace(
      /\[\n\s+(?=[-\d"])([^[\]]*?)\n\s+\]/g,
      (_, inside: string) => '[' + inside.replace(/\n\s+/g, ' ') + ']',
    ) + '\n'
  )
}

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const point = (value: unknown): value is XY =>
  Array.isArray(value) && value.length === 2 && value.every((n) => typeof n === 'number' && Number.isFinite(n))
const isFloor = (value: unknown): value is DoorFloor => ['B', '1', '2', '3', '4'].includes(value as string)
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
  return { version: 1, trails: value.trails, points, paths, ...(Object.keys(doors).length ? { doors } : {}) }
}
