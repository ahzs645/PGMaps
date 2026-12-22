/** Choosing part of a line: the whole of it, a stretch, or one place. Metres along the drawn route. */
import { lineLength } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { drawnRoute } from './exposure'
import type { TwinLine, TwinSite } from './model'

export interface Stretch {
  line: TwinLine
  from: number
  to: number
}
/** Metres a stretch is when nobody has said how long. */
export const STRETCH = 5000
/** Metres of the shortest stretch that can be set by hand. */
const SHORTEST = 200

export const routeLength = (line: TwinLine) => lineLength(drawnRoute(line))

/** The five kilometres that hold a place, counted from the line's start, or all of a line not much longer. */
export function stretchAround(length: number, along: number): [from: number, to: number] {
  if (length <= STRETCH * 1.2) return [0, length]
  const from = Math.min(length - STRETCH, Math.max(0, Math.floor(along / STRETCH) * STRETCH))
  return [from, from + STRETCH]
}

/** A stretch let out, or taken in, so that an end of it is at a place: the end that is nearer. */
export function reachTo([from, to]: readonly [number, number], along: number): [from: number, to: number] {
  if (along <= from) return [along, to]
  if (along >= to) return [from, along]
  return along - from < to - along ? [along, to] : [from, along]
}

/** Both ends on the line, in order and far enough apart to see. */
export function fitStretch(length: number, a: number, b: number): [from: number, to: number] {
  let [from, to] = [Math.max(0, Math.min(a, b)), Math.min(length, Math.max(a, b))]
  if (to - from < SHORTEST) {
    const middle = Math.min(length - SHORTEST / 2, Math.max(SHORTEST / 2, (from + to) / 2))
    ;[from, to] = [Math.max(0, middle - SHORTEST / 2), Math.min(length, middle + SHORTEST / 2)]
  }
  return [from, to]
}
export const isWhole = (length: number, from: number, to: number) => from < 25 && to > length - 25

/** A stretch in the address, `line:from-to` in kilometres. */
export const stretchCode = (line: string, from: number, to: number) =>
  `${line}:${(from / 1000).toFixed(2)}-${(to / 1000).toFixed(2)}`
export function readStretch(site: TwinSite, code: string): Stretch | null {
  const [id, range = ''] = code.split(':')
  const line = site.lines.find((item) => item.id === id)
  const [from, to] = range.split('-').map((km) => Number(km) * 1000)
  if (!line || !range || !Number.isFinite(from) || !Number.isFinite(to)) return null
  const [start, end] = fitStretch(routeLength(line), from, to)
  return { line, from: start, to: end }
}
