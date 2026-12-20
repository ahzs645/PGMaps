/**
 * Reads a gq style registry (`reg_main.json` and any registry gq writes) into the style model, so
 * New Graph Environment's field-project symbology reaches PGMaps' styled exports, block sheet and
 * plan through the same style library as any QGIS file.
 *
 * Provenance: ported from gq (https://github.com/NewGraphEnvironment/gq, MIT, © 2026 New Graph
 * Environment Ltd.), reviewed at commit 2e40b8dc38a30190b5a62db74e35186e5cec0a34. The registry's
 * meaning follows gq's own readers: `gq_mapgl_style.R` and `gq_mapgl_classes()` (fill, stroke, mark,
 * classification, `__empty__` as everything else, a dash string `"2.5;3.5"`) and `gq_symbol.R`
 * (a mark's `radius` is its diameter in millimetres; widths are QGIS millimetres). TypeScript, no
 * upstream code. The notice is `NOTICE-GQ.md` beside this file.
 *
 * Every part the model cannot carry is an `ExchangeDiagnostic`, as in the QGIS reader; sizes are
 * converted to points exactly as that reader converts a QML, so the two agree on the same style.
 * No DOM or network access.
 */
import type { LineLayer, LineSymbol, PointSymbol, AreaSymbol, SheetSymbol } from '@/lib/mapSheet/symbols'
import type { StrokeStyle } from '@/lib/mapSheet/drawOps'
import { parseColor, toHexAlpha } from '../color'
import { iconForMarkerName } from '../iconGeometry'
import type { FieldValue, LabelStyle, ReadResult, RuleFilter, StyleRule, StyledLayer } from '../model'
import { Diagnostics, POINTS_PER_MM, roundPt } from '../qgis/qgisXml'

/** A colour, width and dash of one class or one top-level part, as the registry writes them. */
export interface GqPart {
  color?: string
  opacity?: number
  width?: number
  dash?: string
  style?: string
  shape?: string
  radius?: number
  stroke_color?: string
  stroke_width?: number
  outline_color?: string
  outline_width?: number
  outline_opacity?: number
  casing_color?: string
  casing_width?: number
  label?: string
}
export interface GqLayer {
  type: string
  source_layer?: string
  fill?: GqPart | null
  stroke?: GqPart | null
  mark?: GqPart | null
  casing?: GqPart | null
  overlay?: GqPart | null
  classification?: { field: string; classes: Record<string, GqPart> } | null
  label?: Record<string, unknown> | null
  renderer?: string
  note?: string
}
export interface GqRegistry {
  name: string
  version: string
  source?: string
  layers: Record<string, GqLayer>
}

/** gq's catch-all class: QGIS's "all other values". */
export const GQ_EMPTY_CLASS = '__empty__'
/** QGIS's default line width and outline colour, used where the registry leaves them out. */
const DEFAULT_WIDTH_MM = 0.26
const DEFAULT_OUTLINE = '#232323'
const PEN_STYLES: Record<string, number[]> = {
  dash: [4, 2],
  dot: [1, 2],
  'dash dot': [4, 2, 1, 2],
  'dash dot dot': [4, 2, 1, 2, 1, 2],
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

/** Whether parsed JSON is a gq registry: a name, a version and layers keyed by name, each with a type. */
export function isGqRegistry(value: unknown): value is GqRegistry {
  if (!isObject(value) || typeof value.name !== 'string' || typeof value.version !== 'string') return false
  const layers = value.layers
  if (!isObject(layers)) return false
  const entries = Object.values(layers)
  return entries.length > 0 && entries.every((layer) => isObject(layer) && typeof layer.type === 'string')
}

/** The CSS colour names gq's hand-curated layers use; QGIS-extracted ones are always hex. */
const NAMED: Record<string, string> = {
  white: '#ffffff',
  black: '#000000',
  red: '#ff0000',
  green: '#008000',
  blue: '#0000ff',
  yellow: '#ffff00',
  orange: '#ffa500',
  grey: '#808080',
  gray: '#808080',
}

const mm = (value: number | undefined, fallback: number) =>
  roundPt((typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback) * POINTS_PER_MM)
const opacityOf = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : undefined

class GqReader {
  constructor(
    readonly diagnostics: Diagnostics,
    readonly subject: string,
  ) {}

  /** A colour as `#rrggbb(aa)`, or undefined with a warning when it is not one. */
  colour(value: string | undefined): string | undefined {
    if (!value) return undefined
    const parsed = parseColor(NAMED[value.trim().toLowerCase()] ?? value)
    if (parsed) return toHexAlpha(parsed)
    this.diagnostics.warning(
      this.subject,
      `The colour "${value.slice(0, 40)}" is not one PGMaps reads; it was left out.`,
    )
    return undefined
  }

  /** A stroke from a colour, width in mm, opacity and dash string or pen style; null for no line. */
  stroke(part: GqPart, color = part.color, widthMm = part.width, opacity = part.opacity): StrokeStyle | null {
    if (part.style === 'none' || part.style === 'no') return null
    color = this.colour(color)
    if (!color) return null
    let width = mm(widthMm, DEFAULT_WIDTH_MM)
    if (width === 0) {
      this.diagnostics.warning(this.subject, 'A hairline (width 0) was read as 0.25 pt.')
      width = 0.25
    }
    const stroke: StrokeStyle = { color, width }
    const alpha = opacityOf(opacity)
    if (alpha !== undefined && alpha < 1) stroke.opacity = alpha
    const dash = (part.dash ?? '').trim()
    if (dash && dash !== 'no' && dash !== 'solid') {
      const numbers = dash.split(/[; ]+/).map(Number)
      if (numbers.every((n) => Number.isFinite(n) && n >= 0) && numbers.some((n) => n > 0))
        stroke.dash = numbers.map((n) => mm(n, 0))
      else if (PEN_STYLES[dash]) {
        stroke.dash = PEN_STYLES[dash].map((d) => roundPt(d * width))
        this.diagnostics.warning(this.subject, `The "${dash}" pen style was read as a dash pattern in line widths.`)
      } else this.diagnostics.warning(this.subject, `The dash "${dash.slice(0, 40)}" was read as solid.`)
    }
    return stroke
  }

  line(label: string, part: GqPart, casing?: GqPart | null, overlay?: GqPart | null): LineSymbol | null {
    const main = this.stroke(part)
    if (!main) return null
    const layers: LineLayer[] = []
    const casingColor = part.casing_color ?? casing?.color
    if (casingColor) {
      const under = this.stroke({}, casingColor, part.casing_width ?? casing?.width, casing?.opacity)
      if (under) layers.push(under)
    }
    layers.push(main)
    if (overlay?.color) {
      const top = this.stroke(overlay)
      if (top) layers.push(top)
    }
    return { kind: 'line', label, layers }
  }

  area(label: string, fill: GqPart | null | undefined, outline: GqPart | null | undefined): AreaSymbol {
    const symbol: AreaSymbol = { kind: 'area', label, outline: [] }
    const fillOpacity = opacityOf(fill?.opacity)
    const fillColour = this.colour(fill?.color)
    if (fillColour && fillOpacity !== 0) {
      symbol.fill = fillColour
      if (fillOpacity !== undefined && fillOpacity < 1) symbol.fillOpacity = fillOpacity
    }
    if (outline) {
      const stroke = this.stroke(outline)
      if (stroke) symbol.outline.push(stroke)
    }
    return symbol
  }

  point(label: string, mark: GqPart, fill?: GqPart | null): PointSymbol | null {
    const shape = mark.shape ?? 'circle'
    let icon = iconForMarkerName(shape)
    if (!icon) {
      this.diagnostics.warning(this.subject, `The "${shape}" marker shape has no PGMaps icon; it was drawn as a dot.`)
      icon = 'dot'
    } else if (icon !== shape)
      this.diagnostics.warning(this.subject, `The "${shape}" marker was drawn with the PGMaps "${icon}" icon.`)
    const color = this.colour(fill?.color ?? mark.color)
    if (!color) return null
    const alpha = opacityOf(fill?.opacity ?? mark.opacity)
    if (alpha !== undefined && alpha < 1) this.diagnostics.warning(this.subject, 'A marker opacity is not kept.')
    const symbol: PointSymbol = { kind: 'point', label, icon, size: mm(mark.radius, 2), color }
    const outline = this.colour(mark.stroke_color)
    if (outline && outline !== color) symbol.secondary = outline
    return symbol
  }
}

/** A field's kind from its class values: numbers only when every value reads as one. */
function classValues(keys: string[]): { type: 'string' | 'number'; values: FieldValue[] } {
  const numeric = keys.length > 0 && keys.every((key) => /^-?\d+(\.\d+)?$/.test(key))
  return numeric ? { type: 'number', values: keys.map(Number) } : { type: 'string', values: keys }
}

/** The one field a label reads: its `field`, or an expression that is only a quoted field name. */
function labelOf(raw: Record<string, unknown>, reader: GqReader): LabelStyle | null {
  const { diagnostics, subject } = reader
  let field = typeof raw.field === 'string' ? raw.field : null
  const expression = typeof raw.expression === 'string' ? raw.expression.trim() : ''
  if (!field && expression) {
    const only = /^"([^"]+)"$/.exec(expression)
    if (only) field = only[1]
    else {
      diagnostics.warning(subject, `Labels from the expression ${expression.slice(0, 80)} are not read.`)
      return null
    }
  }
  if (!field) return null
  const size = typeof raw.size === 'number' && raw.size > 0 ? raw.size : 8
  const label: LabelStyle = {
    field,
    size,
    color: (typeof raw.color === 'string' && reader.colour(raw.color)) || '#000000',
    placement: raw.placement === 'line' || raw.placement === 'curved' ? 'line' : 'point',
  }
  const halo = isObject(raw.halo) && typeof raw.halo.color === 'string' ? reader.colour(raw.halo.color) : undefined
  if (halo && isObject(raw.halo)) label.halo = { color: halo, width: mm(raw.halo.width as number | undefined, 0.5) }
  if (raw.weight === 'bold') label.bold = true
  if (typeof raw.font === 'string') diagnostics.info(subject, `The label font ${raw.font} is drawn in PGMaps' font.`)
  return label
}

/** Abbreviations gq's layer keys use, written as the data sets write them. */
const ACRONYMS = /\b(bc|bec|dra|fiss|ften|fwa|moti|pscis|utm|frep|st|bt)\b/g

/** A layer's name for a legend from its registry key: `roads_ften` reads "Roads FTEN". */
export const layerName = (key: string) =>
  key
    .replace(/_/g, ' ')
    .replace(ACRONYMS, (word) => word.toUpperCase())
    .replace(/^./, (c) => c.toUpperCase())

/** One registry layer as a styled layer, or null with an error saying why. */
export function readGqLayer(key: string, layer: GqLayer, diagnostics: Diagnostics): StyledLayer | null {
  const subject = key
  const geometry = layer.type === 'polygon' ? 'polygon' : layer.type === 'line' ? 'line' : layer.type
  if (geometry !== 'polygon' && geometry !== 'line' && geometry !== 'point') {
    diagnostics.error(subject, `A ${layer.type} layer's style is not read; only vector layers are.`)
    return null
  }
  if (layer.renderer && layer.renderer !== 'categorized' && layer.renderer !== 'single')
    diagnostics.warning(subject, `The ${layer.renderer.replace(/_/g, ' ')} renderer was read from its first rule only.`)
  const reader = new GqReader(diagnostics, subject)
  const name = layerName(key)
  const symbolFor = (label: string, part: GqPart | null | undefined): SheetSymbol | null => {
    if (geometry === 'line') {
      // A class keeps the layer's width and opacity where it gives none, never its dash.
      const base = part ? { width: layer.stroke?.width, opacity: layer.stroke?.opacity, ...part } : layer.stroke
      return base ? reader.line(label, base, layer.casing, layer.overlay) : null
    }
    if (geometry === 'polygon') {
      if (!part) return reader.area(label, layer.fill, layer.stroke)
      // A class is outlined only when it or the layer says so; then QGIS's default colour fills the gap.
      const outlined = part.outline_color !== undefined || part.outline_width !== undefined || !!layer.stroke
      const outline: GqPart | null = outlined
        ? {
            color: part.outline_color ?? layer.stroke?.color ?? DEFAULT_OUTLINE,
            width: part.outline_width ?? layer.stroke?.width,
            opacity: part.outline_opacity ?? layer.stroke?.opacity,
            style: layer.stroke?.style,
          }
        : null
      return reader.area(label, { color: part.color, opacity: part.opacity ?? layer.fill?.opacity }, outline)
    }
    const mark = part ?? layer.mark
    return mark ? reader.point(label, mark, part ? null : layer.fill) : null
  }

  const fields: StyledLayer['fields'] = []
  const rules: StyleRule[] = []
  const classification = layer.classification
  if (classification && isObject(classification.classes) && typeof classification.field === 'string') {
    const keys = Object.keys(classification.classes).filter((k) => k !== GQ_EMPTY_CLASS)
    const { type, values } = classValues(keys)
    fields.push({ name: classification.field, type })
    // Classes with the same legend text and symbol become one rule, as gq's legends show them.
    const grouped = new Map<string, { label: string; symbol: SheetSymbol; values: FieldValue[] }>()
    keys.forEach((k, i) => {
      const part = classification.classes[k]
      const label = part.label ?? k
      const symbol = symbolFor(label, part)
      if (!symbol) return diagnostics.warning(subject, `The class ${k} has no colour and was left out.`)
      const id = `${label}\u0000${JSON.stringify(symbol)}`
      const group = grouped.get(id) ?? { label, symbol, values: [] }
      group.values.push(values[i])
      grouped.set(id, group)
    })
    for (const group of grouped.values()) {
      const filter: RuleFilter =
        group.values.length === 1
          ? { field: classification.field, op: 'eq', value: group.values[0] }
          : { field: classification.field, op: 'in', values: group.values }
      rules.push({ label: group.label, filter, symbol: group.symbol })
    }
    const empty = classification.classes[GQ_EMPTY_CLASS]
    const rest = empty ? symbolFor(empty.label ?? 'Other', empty) : null
    if (rest) rules.push({ label: empty!.label ?? 'Other', filter: null, symbol: rest })
  } else {
    const symbol = symbolFor(name, null)
    const empty = symbol?.kind === 'area' && !symbol.fill && !symbol.outline.length
    if (symbol && !empty) rules.push({ label: name, filter: null, symbol })
  }
  if (!rules.length) {
    diagnostics.error(subject, 'The layer has no symbology to read.')
    return null
  }
  if (layer.note) diagnostics.warning(subject, layer.note)
  const styled: StyledLayer = { id: key.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 63), name, geometry, fields, rules }
  const label = isObject(layer.label) ? labelOf(layer.label, reader) : null
  if (label) {
    if (!fields.some((f) => f.name === label.field)) fields.push({ name: label.field, type: 'string' })
    styled.label = label
  }
  return styled
}

/** Reads a whole registry; each layer succeeds or fails on its own. Throws when it is not a registry. */
export function readGqRegistry(text: string | unknown): ReadResult {
  const value = typeof text === 'string' ? (JSON.parse(text) as unknown) : text
  if (!isGqRegistry(value)) throw Error('This is not a gq style registry: it needs a name, a version and layers.')
  const diagnostics = new Diagnostics('gq')
  const layers: StyledLayer[] = []
  for (const [key, layer] of Object.entries(value.layers)) {
    const styled = readGqLayer(key, layer, diagnostics)
    if (styled) layers.push(styled)
  }
  return { format: 'gq', layers, symbols: [], layouts: [], diagnostics: diagnostics.list }
}
