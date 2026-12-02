/**
 * A source's colours: a lookup from each cell value to RGBA for the map, legend rows, and the colour
 * files saved beside a GeoTIFF (an ArcGIS `.clr`, a QGIS `.qml`) so either program opens it in the
 * plan's colours. Classes run `min < value <= max`, as the block sheet's do; categories are exact
 * codes. Thresholds are in the source's values (`scale`, `offset` applied); a table is in its cells.
 * DOM and network free.
 */
import type { RasterStyle, RasterValues } from './types'

const HEX = /^#[0-9a-f]{6}$/i

export function hexRgb(hex: string): [number, number, number] {
  const v = parseInt(hex.slice(1), 16)
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255]
}

/** A cell's value from what the file stores. */
export const cellValue = (raw: number, values?: Pick<RasterValues, 'scale' | 'offset'>) =>
  raw * (values?.scale ?? 1) + (values?.offset ?? 0)

/** The colour of a value, or null where it is drawn clear. */
export function styleColor(style: RasterStyle, value: number): string | null {
  if (!Number.isFinite(value)) return null
  if (style.kind === 'ramp') return rampColor(style, value)
  if (style.kind === 'categories') return style.categories.find((c) => c.value === value)?.color ?? null
  return (
    style.classes.find((c) => (c.min === undefined || value > c.min) && (c.max === undefined || value <= c.max))
      ?.color ?? null
  )
}

function rampColor(style: Extract<RasterStyle, { kind: 'ramp' }>, value: number): string | null {
  if (value < style.min || !style.colors.length) return null
  const t = Math.min(1, (value - style.min) / Math.max(1e-12, style.max - style.min)) * (style.colors.length - 1)
  const k = Math.min(style.colors.length - 2, Math.floor(t))
  if (style.colors.length === 1) return style.colors[0]
  const [a, b] = [hexRgb(style.colors[k]), hexRgb(style.colors[k + 1])]
  const f = t - k
  return `#${[0, 1, 2]
    .map((i) =>
      Math.round(a[i] + (b[i] - a[i]) * f)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`
}

const tables = new WeakMap<object, Map<string, Uint8Array>>()

/**
 * RGBA for every whole cell from 0 to `size − 1`, four bytes each; built once a style and size. A
 * fractional cell (a float CHM) is looked up rounded up, which keeps `min < value <= max`.
 */
export function styleTable(
  style: RasterStyle,
  values: Pick<RasterValues, 'scale' | 'offset' | 'nodata'> | undefined,
  size: number,
): Uint8Array {
  const key = `${size}|${values?.scale ?? 1}|${values?.offset ?? 0}|${values?.nodata?.join(',') ?? ''}`
  let bySize = tables.get(style)
  if (!bySize) tables.set(style, (bySize = new Map()))
  let table = bySize.get(key)
  if (table) return table
  table = new Uint8Array(size * 4)
  const nodata = new Set(values?.nodata ?? [])
  for (let raw = 0; raw < size; raw++) {
    if (nodata.has(raw)) continue
    const color = styleColor(style, cellValue(raw, values))
    if (!color) continue
    const [r, g, b] = hexRgb(color)
    table.set([r, g, b, 255], raw * 4)
  }
  bySize.set(key, table)
  return table
}

/**
 * RGBA for a grid of cells in a style; clear where the style draws nothing, the cell is no data, or
 * the cell is past the table (`size`).
 */
export function colourCells(
  cells: ArrayLike<number>,
  style: RasterStyle,
  values: Pick<RasterValues, 'scale' | 'offset' | 'nodata'> | undefined,
  { size = 65_536, nodata = null, opacity = 255 }: { size?: number; nodata?: number | null; opacity?: number } = {},
): Uint8ClampedArray<ArrayBuffer> {
  const table = styleTable(style, values, size)
  const rgba = new Uint8ClampedArray(cells.length * 4)
  for (let i = 0; i < cells.length; i++) {
    const raw = cells[i]
    if (raw === nodata || !(raw >= 0)) continue
    const k = Math.ceil(raw)
    if (k >= size) continue
    const t = k * 4
    if (!table[t + 3]) continue
    rgba[i * 4] = table[t]
    rgba[i * 4 + 1] = table[t + 1]
    rgba[i * 4 + 2] = table[t + 2]
    rgba[i * 4 + 3] = opacity
  }
  return rgba
}

/** A legend row a style draws. */
export interface StyleLegendRow {
  label: string
  color: string
}

/** The style's drawn rows, low to high, with the unit after a class's range. */
export function styleLegend(style: RasterStyle, unit = ''): StyleLegendRow[] {
  if (style.kind === 'ramp') {
    const suffix = unit && unit !== 'class' ? ` ${unit}` : ''
    return [0, 0.25, 0.5, 0.75, 1].map((t) => {
      const value = style.min + (style.max - style.min) * t
      return { label: `${Math.round(value * 10) / 10}${suffix}`, color: rampColor(style, value)! }
    })
  }
  if (style.kind === 'categories')
    return style.categories.filter((c) => c.color).map((c) => ({ label: c.label, color: c.color! }))
  const suffix = unit && unit !== 'class' && unit !== 'year' ? ` ${unit}` : ''
  return style.classes.filter((c) => c.color).map((c) => ({ label: `${c.label}${suffix}`, color: c.color! }))
}

/** Whether a style is well formed: colours as `#rrggbb`, classes in order, codes once each. */
export function styleProblems(style: RasterStyle): string[] {
  const problems: string[] = []
  if (style.kind === 'ramp') {
    if (!(style.max > style.min)) problems.push('A ramp needs a max above its min.')
    if (!style.colors.length || style.colors.some((c) => !HEX.test(c))) problems.push('A ramp needs #rrggbb colours.')
    return problems
  }
  const rows = style.kind === 'classes' ? style.classes : style.categories
  if (!rows.length) problems.push('The style lists no classes.')
  for (const row of rows) {
    if (row.color !== null && !HEX.test(row.color)) problems.push(`${row.label}: colour ${row.color} is not #rrggbb.`)
    if (typeof row.label !== 'string' || !row.label) problems.push('A class has no label.')
  }
  if (style.kind === 'categories') {
    const seen = new Set<number>()
    for (const c of style.categories) {
      if (!Number.isFinite(c.value)) problems.push(`${c.label}: its value is not a number.`)
      if (seen.has(c.value)) problems.push(`Code ${c.value} is listed twice.`)
      seen.add(c.value)
    }
  }
  return problems
}

const rgbText = (hex: string) => hexRgb(hex).join(' ')
const xml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/**
 * An ArcGIS colour map (`.clr`): one line a cell, `cell red green blue`, for every cell from 0 to
 * `size − 1` the style draws. Cells it leaves out draw as no colour.
 */
export function styleColourMap(
  style: RasterStyle,
  values: Pick<RasterValues, 'scale' | 'offset' | 'nodata'> | undefined,
  size: number,
) {
  const lines: string[] = []
  const nodata = new Set(values?.nodata ?? [])
  for (let raw = 0; raw < size; raw++) {
    if (nodata.has(raw)) continue
    const color = styleColor(style, cellValue(raw, values))
    if (color) lines.push(`${raw} ${rgbText(color)}`)
  }
  return `${lines.join('\r\n')}\r\n`
}

/**
 * A QGIS style (`.qml`). Classes: a discrete pseudocolour, each item its class's upper bound in cells
 * (QGIS colours a cell by the first item at or over it), the clear classes transparent. Categories: a
 * paletted renderer, a code each.
 */
export function styleQgis(
  style: RasterStyle,
  values: Pick<RasterValues, 'scale' | 'offset' | 'unit'> | undefined,
  maxCell: number,
) {
  const scale = values?.scale ?? 1,
    offset = values?.offset ?? 0
  const unit = values?.unit && values.unit !== 'class' && values.unit !== 'year' ? ` ${values.unit}` : ''
  const toCell = (value: number) => (value - offset) / scale
  if (style.kind === 'ramp') {
    const items = style.colors.map((color, i) => {
      const value = style.min + ((style.max - style.min) * i) / Math.max(1, style.colors.length - 1)
      return `          <item alpha="255" value="${Math.round(toCell(value) * 1e6) / 1e6}" label="${Math.round(value * 10) / 10}${unit}" color="${color}"/>`
    })
    return `<!DOCTYPE qgis PUBLIC 'http://mrcc.com/qgis.dtd' 'SYSTEM'>
<qgis version="3.28" styleCategories="Symbology">
  <pipe>
    <rasterrenderer type="singlebandpseudocolor" band="1" opacity="1" alphaBand="-1" classificationMin="${toCell(style.min)}" classificationMax="${toCell(style.max)}" nodataColor="">
      <rastershader>
        <colorrampshader colorRampType="INTERPOLATED" classificationMode="1" clip="1" minimumValue="${toCell(style.min)}" maximumValue="${toCell(style.max)}">
${items.join('\n')}
        </colorrampshader>
      </rastershader>
    </rasterrenderer>
  </pipe>
</qgis>
`
  }
  if (style.kind === 'categories') {
    const entries = style.categories.map(
      (c) =>
        `        <paletteEntry value="${c.value}" alpha="${c.color ? 255 : 0}" color="${c.color ?? '#ffffff'}" label="${xml(c.label)}"/>`,
    )
    return `<!DOCTYPE qgis PUBLIC 'http://mrcc.com/qgis.dtd' 'SYSTEM'>
<qgis version="3.28" styleCategories="Symbology">
  <pipe>
    <rasterrenderer type="paletted" band="1" opacity="1" alphaBand="-1" nodataColor="">
      <colorPalette>
${entries.join('\n')}
      </colorPalette>
    </rasterrenderer>
  </pipe>
</qgis>
`
  }
  const items = style.classes.map((c) => {
    const value = c.max === undefined ? maxCell : Math.round(toCell(c.max) * 1e6) / 1e6
    const label = `${c.label.replace(/\s*-\s*/, '–')}${unit}`
    return c.color
      ? `          <item alpha="255" value="${value}" label="${xml(label)}" color="${c.color}"/>`
      : `          <item alpha="0" value="${value}" label="${xml(label)} (clear)" color="#ffffff"/>`
  })
  return `<!DOCTYPE qgis PUBLIC 'http://mrcc.com/qgis.dtd' 'SYSTEM'>
<qgis version="3.28" styleCategories="Symbology">
  <pipe>
    <rasterrenderer type="singlebandpseudocolor" band="1" opacity="1" alphaBand="-1" classificationMin="0" classificationMax="${maxCell}" nodataColor="">
      <rastershader>
        <colorrampshader colorRampType="DISCRETE" classificationMode="1" clip="0" minimumValue="0" maximumValue="${maxCell}" labelPrecision="0">
${items.join('\n')}
        </colorrampshader>
      </rastershader>
    </rasterrenderer>
  </pipe>
</qgis>
`
}
