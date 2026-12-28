/**
 * The colours the plan draws Meta CHM v2 in. The block sheet's canopy classes stay the classes (the
 * same 5 m bins, clear under 5 m); only their colours can change, to a ramp the person picks. The
 * default is the sheet's own colours, so the plan reads like a company canopy sheet until someone
 * chooses otherwise. The owner's decision of 2 December 2026 (see AGENTS.md beside the road
 * colouring exception). The block sheet itself always prints its fixed classes.
 *
 * DOM and network free.
 */
import { CANOPY_HEIGHT_CLASSES, type RasterClass } from '@/lib/forestry/blockSheet/styles'

/** The ramp id that means the block sheet's own class colours. */
export const CANOPY_SHEET_RAMP = 'sheet'

export interface CanopyColouring {
  /** `CANOPY_SHEET_RAMP`, a toolkit ramp id, or one of the person's own (its colours in `rampColors`). */
  ramp: string
  /** Tallest class first. */
  reverse?: boolean
  /** A ramp of the person's own travels as its colours, low to high. */
  rampColors?: readonly string[]
}

export const DEFAULT_CANOPY_COLOURING: CanopyColouring = { ramp: CANOPY_SHEET_RAMP }

/** The classes the canopy is drawn in: the sheet's bins, coloured or clear. */
const DRAWN = CANOPY_HEIGHT_CLASSES.filter((c) => c.color)
/** How many coloured classes there are (5 m bins from 5 m, and 40 m and over). */
export const CANOPY_CLASS_COUNT = DRAWN.length
/** The block sheet's class colours, low to high. */
export const CANOPY_SHEET_COLORS: readonly string[] = DRAWN.map((c) => c.color!)

const HEX = /^#[0-9a-f]{6}$/i

function rgb(hex: string): [number, number, number] {
  const v = parseInt(hex.slice(1), 16)
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255]
}
const hex2 = (n: number) =>
  Math.round(Math.min(255, Math.max(0, n)))
    .toString(16)
    .padStart(2, '0')

/** `count` colours spread evenly along `anchors` (low to high), as `#rrggbb`. */
export function sampleRamp(anchors: readonly string[], count: number): string[] {
  const stops = anchors.filter((a) => HEX.test(a)).map(rgb)
  if (!stops.length) return []
  if (stops.length === 1 || count === 1) return Array.from({ length: count }, () => `#${stops[0].map(hex2).join('')}`)
  return Array.from({ length: count }, (_, i) => {
    const t = (i / (count - 1)) * (stops.length - 1)
    const k = Math.min(stops.length - 2, Math.floor(t))
    const f = t - k
    return `#${[0, 1, 2].map((j) => hex2(stops[k][j] + (stops[k + 1][j] - stops[k][j]) * f)).join('')}`
  })
}

/**
 * The colour of each drawn class, low to high, for a colouring. `rampAnchors` finds a ramp's anchor
 * colours by id (the toolkit's `COLOR_RAMPS`, passed in to keep this file free of the toolkit); an id it
 * does not know falls back to the sheet's colours.
 */
export function canopyClassColors(
  colouring: CanopyColouring,
  rampAnchors: (id: string) => readonly string[] | undefined,
): string[] {
  const anchors =
    colouring.ramp === CANOPY_SHEET_RAMP
      ? null
      : colouring.rampColors?.length
        ? colouring.rampColors
        : rampAnchors(colouring.ramp)
  const colors = anchors ? sampleRamp(anchors, CANOPY_CLASS_COUNT) : []
  const chosen = colors.length === CANOPY_CLASS_COUNT ? colors : [...CANOPY_SHEET_COLORS]
  return colouring.reverse ? chosen.reverse() : chosen
}

const classLists = new Map<string, readonly RasterClass[]>()

/**
 * The sheet's classes with these colours (low to high), one list per set of colours, so the colour
 * table built from it (`canopyColours`) is built once. The sheet's own colours give the sheet's list.
 */
export function canopyClassesWith(colors: readonly string[]): readonly RasterClass[] {
  const key = colors.join(',').toLowerCase()
  if (key === CANOPY_SHEET_COLORS.join(',').toLowerCase()) return CANOPY_HEIGHT_CLASSES
  let classes = classLists.get(key)
  if (classes) return classes
  if (colors.length !== CANOPY_CLASS_COUNT || !colors.every((c) => HEX.test(c)))
    throw Error(`A canopy colouring needs ${CANOPY_CLASS_COUNT} colours as #rrggbb.`)
  let i = 0
  classes = CANOPY_HEIGHT_CLASSES.map((c) => (c.color ? { ...c, color: colors[i++].toLowerCase() } : c))
  classLists.set(key, classes)
  return classes
}

/** Colours as a tile URL's query value: `ff7f7f-4ce600-…`, or null for an unreadable one. */
export function canopyPaletteParam(colors: readonly string[]) {
  return colors.map((c) => c.slice(1).toLowerCase()).join('-')
}
export function parseCanopyPalette(param: string | null | undefined): string[] | null {
  if (!param) return null
  const colors = param.split('-').map((c) => `#${c}`)
  return colors.length === CANOPY_CLASS_COUNT && colors.every((c) => HEX.test(c)) ? colors : null
}

/** A stored colouring, or the default for anything unreadable. */
export function parseCanopyColouring(value: unknown): CanopyColouring {
  if (!value || typeof value !== 'object') return DEFAULT_CANOPY_COLOURING
  const v = value as Record<string, unknown>
  if (typeof v.ramp !== 'string' || !v.ramp) return DEFAULT_CANOPY_COLOURING
  const rampColors =
    Array.isArray(v.rampColors) && v.rampColors.every((c) => typeof c === 'string' && HEX.test(c))
      ? (v.rampColors as string[])
      : undefined
  return {
    ramp: v.ramp,
    ...(v.reverse === true ? { reverse: true } : {}),
    ...(rampColors?.length ? { rampColors } : {}),
  }
}
