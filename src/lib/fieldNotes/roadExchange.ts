import {
  MAP_NOTE_COLORS,
  MAX_MAP_NOTES,
  MAX_NOTE_POINTS,
  MAX_TOTAL_NOTE_POINTS,
  MAX_NOTE_TEXT,
  type MapNote,
  type MapNoteKind,
} from './mapNotes'
import { readNotes, serializeNotes, type FieldNote } from './notebook'
type Coordinate = [number, number]
const MIN_POINTS: Record<MapNoteKind, number> = { pin: 1, sketch: 2, line: 2, area: 3 }
const KINDS = Object.keys(MIN_POINTS) as MapNoteKind[]

function fail(message: string): never {
  throw Error(message)
}

function coordinate(value: unknown, label: string): Coordinate {
  if (
    !Array.isArray(value) ||
    value.length < 2 ||
    !value.slice(0, 2).every((n) => typeof n === 'number' && Number.isFinite(n)) ||
    Math.abs(value[0]) > 180 ||
    Math.abs(value[1]) > 90
  )
    fail(`${label} must be a longitude/latitude pair.`)
  return [value[0], value[1]]
}

/** Validates notes read from a project file; anything malformed is rejected, never repaired. */
export function parseMapNotes(raw: unknown): MapNote[] {
  if (!Array.isArray(raw)) fail('Map notes must be a list.')
  if (raw.length > MAX_MAP_NOTES) fail(`A project holds at most ${MAX_MAP_NOTES} map notes.`)
  const ids = new Set<string>()
  let total = 0
  const notes = raw.map((entry, index): MapNote => {
    const label = `Map note ${index + 1}`
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) fail(`${label} must be an object.`)
    const r = entry as Record<string, unknown>
    if (typeof r.id !== 'string' || !r.id || r.id.length > 100) fail(`${label} needs an ID.`)
    if (ids.has(r.id)) fail(`Map note IDs must be unique: ${r.id}.`)
    ids.add(r.id)
    if (!KINDS.includes(r.kind as MapNoteKind)) fail(`${label} has an unknown kind.`)
    const kind = r.kind as MapNoteKind
    if (!Array.isArray(r.points)) fail(`${label} needs points.`)
    if (r.points.length < MIN_POINTS[kind] || r.points.length > (kind === 'pin' ? 1 : MAX_NOTE_POINTS))
      fail(`${label} has the wrong number of points for a ${kind}.`)
    const points = r.points.map((p) => coordinate(p, `${label} point`))
    total += points.length
    if (typeof r.text !== 'string' || r.text.length > MAX_NOTE_TEXT)
      fail(`${label} text must be at most ${MAX_NOTE_TEXT} characters.`)
    if (typeof r.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(r.color)) fail(`${label} needs a #rrggbb colour.`)
    if (typeof r.createdAt !== 'string' || Number.isNaN(Date.parse(r.createdAt))) fail(`${label} needs a date.`)
    const note: MapNote = {
      id: r.id,
      kind,
      points,
      text: r.text,
      color: r.color.toLowerCase(),
      ...(kind === 'line' && r.arrow === true ? { arrow: true } : {}),
      createdAt: r.createdAt,
    }
    if (r.field !== undefined) {
      if (!r.field || typeof r.field !== 'object' || Array.isArray(r.field))
        fail(label + ' has invalid field metadata.')
      // Round-trip only the portable, validated properties. Never trust embedded geometry or ids.
      const portable = annotation({ ...note, field: r.field })
      note.field = roadNote(readNotes(serializeNotes([portable]))[0]).field
    }
    return note
  })
  if (total > MAX_TOTAL_NOTE_POINTS) fail(`Map notes hold at most ${MAX_TOTAL_NOTE_POINTS} points in total.`)
  if (notes.some((n) => n.field)) serializeNotes(notes.filter((n) => n.field).map(annotation))
  return notes
}

/** Field metadata is excluded from plan drawing features and engineering outputs. */
export function annotation(n: MapNote): FieldNote {
  const { track, ...field } = n.field ?? {}
  const kind = n.kind === 'pin' ? 'point' : n.kind === 'area' ? 'polygon' : track || field.fixes ? 'track' : 'line'
  return {
    ...field,
    id: n.id,
    kind,
    points: n.points,
    at: new Date(n.createdAt).toISOString(),
    note: n.text,
    color: n.color,
    arrow: n.arrow,
    sketch: n.kind === 'sketch' || undefined,
  }
}
export function roadNote(n: FieldNote): MapNote {
  const { id, points, at, note, color, arrow, kind, sketch, ...field } = n
  return {
    id,
    kind: kind === 'point' ? 'pin' : kind === 'polygon' ? 'area' : sketch ? 'sketch' : 'line',
    points,
    createdAt: at,
    text: note,
    color: color ?? MAP_NOTE_COLORS[0],
    arrow,
    ...(kind === 'track'
      ? { field: { ...field, track: true as const } }
      : Object.values(field).some((v) => v !== undefined)
        ? { field }
        : {}),
  }
}
export function toField(notes: MapNote[]) {
  return readNotes(serializeNotes(parseMapNotes(notes).map(annotation)))
}
export function mergePlan(current: MapNote[], incoming: FieldNote[]) {
  const ids = new Set(incoming.map((n) => n.id))
  const next = [...current.filter((n) => !ids.has(n.id)), ...incoming.map(roadNote)]
  return parseMapNotes(next)
}
