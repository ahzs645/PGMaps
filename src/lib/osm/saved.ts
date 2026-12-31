/**
 * Squares kept in a file, such as those of a trip's own cities in its zip (docs/openstreetmap-live.md). Only what the
 * readers made of an answer is in it. Pure and DOM-free.
 */
import { asRecord } from '../library/model'
import { SQUARES, type SquareAt, type SquareKind } from './squares'

export const SAVED_SQUARES_FILE = 'map-data.json'
const FORMAT = 'pgmaps-map-data'
const VERSION = 1
const MAX_SQUARES = 400

export interface SavedSquares {
  /** The day it was read, as 2026-12-31. */
  read: string
  /** By `squareKey`. */
  squares: Record<string, unknown>
}

export const savedSquaresText = ({ read, squares }: SavedSquares) =>
  JSON.stringify({ format: FORMAT, version: VERSION, read, source: '© OpenStreetMap contributors, ODbL', squares })

export function parseSquareKey(key: string): SquareAt | null {
  const [, kind, x, y] = /^([a-z]+)\/(-?\d{1,5})\/(-?\d{1,5})$/.exec(key) ?? []
  return kind && Object.hasOwn(SQUARES, kind) ? { kind: kind as SquareKind, x: Number(x), y: Number(y) } : null
}

const isPoint = (value: unknown) =>
  Array.isArray(value) && value.length === 2 && value.every((n) => typeof n === 'number' && Number.isFinite(n))

/** A file somebody was sent is checked as far as a map would trip over it. */
function isSquare(kind: SquareKind, data: unknown): boolean {
  const all = (list: unknown, good: (item: Record<string, unknown>) => boolean) =>
    Array.isArray(list) && list.every((item) => !!asRecord(item) && good(asRecord(item)!))
  if (kind === 'place')
    return all(
      data,
      ({ id, name, category, at, fame, website = 'http:', article = 'http:' }) =>
        [id, name, category].every((words) => typeof words === 'string') &&
        typeof fame === 'number' &&
        [website, article].every((url) => typeof url === 'string' && /^https?:/i.test(url)) &&
        isPoint(at),
    )
  const { ways, stations } = asRecord(data) ?? {}
  return (
    all(
      ways,
      ({ id, at, strokes, title }) =>
        typeof id === 'number' &&
        typeof title === 'string' &&
        Array.isArray(strokes) &&
        Array.isArray(at) &&
        at.every(isPoint),
    ) && all(stations, ({ id, name, at }) => typeof id === 'number' && typeof name === 'string' && isPoint(at))
  )
}

/** The squares of a file that can be used. None when it is something else. */
export function readSavedSquares(value: unknown): SavedSquares | null {
  const file = asRecord(value)
  if (file?.format !== FORMAT || file.version !== VERSION) return null
  const squares = Object.entries(asRecord(file.squares) ?? {})
    .slice(0, MAX_SQUARES)
    .filter(([key, data]) => {
      const at = parseSquareKey(key)
      return at && isSquare(at.kind, data)
    })
  const read = typeof file.read === 'string' && /^\d{4}-\d\d-\d\d$/.test(file.read) ? file.read : ''
  return { read, squares: Object.fromEntries(squares) }
}
