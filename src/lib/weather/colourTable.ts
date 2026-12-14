/**
 * Colour tables in the plain-text format radar viewers share (GR2Analyst's `.pal`, the files
 * wxtools.org hosts): a header of `Product:`, `Units:`, `Step:` and one line per stop.
 *
 * - `Color: v r g b` starts a gradient at `v` that runs to the next stop's colour;
 *   `Color: v r g b r2 g2 b2` runs to its own second colour instead.
 * - `Color4:` is the same with an alpha after each colour (`v r g b a [r2 g2 b2 a2]`).
 * - `SolidColor: v r g b` (and `SolidColor4:`) holds one colour up to the next stop.
 * - A value below the first stop is not drawn; one at or above the last stop takes its colour.
 *
 * DOM-free: the page reads the file, this turns its text into colours.
 */

export type Rgba = readonly [number, number, number, number]

export interface ColourStop {
  value: number
  from: Rgba
  /** Where the gradient ends at the next stop; null holds `from` (a solid stop). */
  to: Rgba | 'next' | null
}

export interface ColourTable {
  product: string | null
  units: string | null
  /** The legend's label step, in the table's units. */
  step: number | null
  /** Stops in rising value order. */
  stops: readonly ColourStop[]
  /** Header lines this reader does not use (`Scale:`, `Offset:`, `RF:` …), kept to report them. */
  ignored: readonly string[]
}

export class ColourTableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ColourTableError'
  }
}

const byte = (value: number) => Math.max(0, Math.min(255, Math.round(value)))

function numbers(text: string, line: number): number[] {
  const parts = text
    .trim()
    .split(/[\s,]+/)
    .filter(Boolean)
  const values = parts.map(Number)
  if (values.some((value) => !Number.isFinite(value)))
    throw new ColourTableError(`Line ${line}: "${text.trim()}" is not a list of numbers.`)
  return values
}

/** Reads a colour table. Throws `ColourTableError` naming the line it cannot read. */
export function parseColourTable(text: string): ColourTable {
  let product: string | null = null
  let units: string | null = null
  let step: number | null = null
  const ignored: string[] = []
  const stops: ColourStop[] = []
  const lines = text.split(/\r?\n/)
  lines.forEach((raw, index) => {
    const line = raw.replace(/[;#].*$/, '').trim()
    if (!line) return
    const colon = line.indexOf(':')
    if (colon < 0) return // A free-text credit line, as some files start with.
    const key = line.slice(0, colon).trim().toLowerCase()
    const rest = line.slice(colon + 1)
    const lineNumber = index + 1
    if (key === 'product') product = rest.trim() || null
    else if (key === 'units') units = rest.trim() || null
    else if (key === 'step') {
      const value = Number(rest.trim())
      step = Number.isFinite(value) && value > 0 ? value : null
    } else if (key === 'color' || key === 'solidcolor' || key === 'color4' || key === 'solidcolor4') {
      const values = numbers(rest, lineNumber)
      const alpha = key.endsWith('4')
      const width = alpha ? 4 : 3
      if (values.length !== 1 + width && values.length !== 1 + 2 * width)
        throw new ColourTableError(
          `Line ${lineNumber}: ${key} takes a value and ${width} or ${2 * width} colour numbers, not ${values.length - 1}.`,
        )
      const colour = (offset: number): Rgba => [
        byte(values[offset]),
        byte(values[offset + 1]),
        byte(values[offset + 2]),
        alpha ? byte(values[offset + 3]) : 255,
      ]
      const solid = key.startsWith('solid')
      const from = colour(1)
      const to = solid ? null : values.length === 1 + 2 * width ? colour(1 + width) : 'next'
      stops.push({ value: values[0], from, to })
    } else ignored.push(line)
  })
  if (!stops.length) throw new ColourTableError('The file has no Color or SolidColor lines.')
  // Files list stops in order; a stable sort keeps two stops at one value in the order written.
  const sorted = stops.map((stop, order) => ({ stop, order }))
  sorted.sort((a, b) => a.stop.value - b.stop.value || a.order - b.order)
  return { product, units, step, stops: sorted.map(({ stop }) => stop), ignored }
}

const mix = (a: Rgba, b: Rgba, t: number): Rgba => [
  byte(a[0] + (b[0] - a[0]) * t),
  byte(a[1] + (b[1] - a[1]) * t),
  byte(a[2] + (b[2] - a[2]) * t),
  byte(a[3] + (b[3] - a[3]) * t),
]

/** The colour of a value, or null below the first stop (not drawn). */
export function colourAt(table: ColourTable, value: number): Rgba | null {
  const { stops } = table
  if (!Number.isFinite(value) || value < stops[0].value) return null
  let index = stops.length - 1
  for (let i = 1; i < stops.length; i += 1)
    if (value < stops[i].value) {
      index = i - 1
      break
    }
  const stop = stops[index]
  const next = stops[index + 1]
  if (!next || stop.to === null) return stop.from
  const end = stop.to === 'next' ? next.from : stop.to
  const span = next.value - stop.value
  return span > 0 ? mix(stop.from, end, (value - stop.value) / span) : stop.from
}

export const rgbaCss = ([r, g, b, a]: Rgba) => (a === 255 ? `rgb(${r} ${g} ${b})` : `rgb(${r} ${g} ${b} / ${a / 255})`)

/** `count` colours evenly over `[from, to]`, transparent where the table draws nothing: a legend's ramp. */
export function sampleColourTable(table: ColourTable, from: number, to: number, count: number): string[] {
  const colours: string[] = []
  for (let i = 0; i < count; i += 1) {
    const value = count === 1 ? from : from + ((to - from) * i) / (count - 1)
    const colour = colourAt(table, value)
    colours.push(colour ? rgbaCss(colour) : 'transparent')
  }
  return colours
}
