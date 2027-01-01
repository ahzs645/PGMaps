/**
 * UNBC's floor plan drawing, made small: the lines of one floor in whole centimetres (`docs/indoor-maps.md`, **See the
 * floor plan drawing over ours**). The files are private and are kept beside the photo library. No DOM and no network.
 */
import { list, object } from '@/lib/jsonGuards'

/** The first place, then the steps from one to the next. Centimetres in the campus drawing: x east, z south. */
type Packed = readonly number[]
const layers = ['walls', 'doors', 'windows', 'stairs', 'columns', 'fixtures'] as const
type Layer = (typeof layers)[number]
/** x, z, x, z … in metres. */
export type PlanLine = Float32Array

export interface PlanDrawing {
  floor: string
  layers: Record<Layer, PlanLine[]>
  /** What only the drawing has, and what only our floor has, further apart than `toleranceCm`. */
  differences: { drawing: PlanLine[]; model: PlanLine[] }
  toleranceCm?: number
  /** Where rooms are, to tell how high the floor is there. */
  rooms: [x: number, z: number][]
}

export const planDrawingModes = [
  { value: 'off', label: 'Off' },
  { value: 'over', label: 'Over ours' },
  { value: 'differences', label: 'Differences' },
] as const
export type PlanDrawingMode = (typeof planDrawingModes)[number]['value']

const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every(Number.isFinite)

function unpacked(line: Packed): PlanLine {
  const out = new Float32Array(line.length)
  let [x, z] = [0, 0]
  for (let i = 0; i < line.length; i += 2) {
    x += line[i]
    z += line[i + 1]
    out[i] = x / 100
    out[i + 1] = z / 100
  }
  return out
}
function linesOf(value: unknown, label: string): PlanLine[] {
  if (value === undefined) return []
  return list(value, label, 200_000).map((line) => {
    if (!isNumbers(line) || line.length < 4 || line.length % 2) throw Error(`${label} has a line that does not read.`)
    return unpacked(line)
  })
}

export function readPlanDrawing(value: unknown): PlanDrawing {
  const { version, floor, layers: packed, differences, toleranceCm, rooms } = object(value, 'The floor plan drawing')
  if (version !== 1 || typeof floor !== 'string')
    throw Error('The floor plan drawing is of a kind this page cannot read.')
  const drawn = object(packed, 'The floor plan drawing')
  const apart = object(differences ?? {}, 'The floor plan drawing')
  return {
    floor,
    layers: Object.fromEntries(layers.map((layer) => [layer, linesOf(drawn[layer], layer)])) as PlanDrawing['layers'],
    differences: { drawing: linesOf(apart.drawing, 'differences'), model: linesOf(apart.model, 'differences') },
    ...(typeof toleranceCm === 'number' && { toleranceCm }),
    rooms: list(rooms ?? [], 'rooms', 20_000).flatMap((room) => {
      const at = Array.isArray(room) ? room.slice(0, 2) : []
      return at.length === 2 && isNumbers(at) ? [[at[0] / 100, at[1] / 100] as [number, number]] : []
    }),
  }
}

/** Seen beside each other by those who cannot tell red from green, on the light floor and on the dark one. */
export const planColours = {
  drawing: { light: '#c2410c', dark: '#fb923c' },
  model: { light: '#1d4ed8', dark: '#60a5fa' },
} as const

export interface PlanStroke {
  lines: readonly PlanLine[]
  of: keyof typeof planColours
  width: number
}
/** From how many pixels to a metre the small things of the drawing show. */
const DETAIL_FROM = 9

/** What to draw, the lowest first. */
export function planStrokes(drawing: PlanDrawing, mode: PlanDrawingMode, scale: number): PlanStroke[] {
  if (mode === 'off') return []
  if (mode === 'differences')
    return [
      { lines: drawing.differences.model, of: 'model', width: 2.5 },
      { lines: drawing.differences.drawing, of: 'drawing', width: 2.5 },
    ]
  const { walls, windows, columns, doors, stairs, fixtures } = drawing.layers
  const small = scale >= DETAIL_FROM ? [...stairs, ...fixtures] : []
  return [
    { lines: small, of: 'drawing', width: 0.75 },
    { lines: doors, of: 'drawing', width: 1 },
    { lines: [...walls, ...windows, ...columns], of: 'drawing', width: 1.5 },
  ]
}

const heights = new WeakMap<object, WeakMap<PlanLine, number>>()
/**
 * How high a line lies: as the floor of the room next to it, since a storey is not level from one building to the
 * next. `floor` is what the heights belong to, and `surface` tells the height of a place on it.
 */
export function lineHeight(
  floor: object,
  rooms: PlanDrawing['rooms'],
  line: PlanLine,
  surface: (x: number, z: number) => number,
) {
  let known = heights.get(floor)
  if (!known) heights.set(floor, (known = new WeakMap()))
  const last = known.get(line)
  if (last !== undefined) return last
  let [near, far] = [rooms[0] ?? [line[0], line[1]], Infinity]
  for (const room of rooms) {
    const d = (room[0] - line[0]) ** 2 + (room[1] - line[1]) ** 2
    if (d < far) [near, far] = [room, d]
  }
  const height = surface(near[0], near[1]) + 0.02
  known.set(line, height)
  return height
}
