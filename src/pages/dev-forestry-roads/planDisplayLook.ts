/**
 * What a plan display look draws beyond a colour, a line style, a width in points and an opacity
 * (`docs/forestry-road-design/plan-display.md`, **Patterns, marks and ground widths**): an area's
 * pattern, a line's marks repeated along it, and a line's width in metres on the ground. Each is
 * carried on the styled feature as plain properties (`lookProperties`) and turned into one sheet
 * symbol (`lookSymbol`), which the live plan (`mapLookProperties`), its legend and the plot book all
 * draw, so the three agree.
 *
 * Pure: no DOM or network access.
 */
import { areaPatternId, areaSdfPatternId, lineMarkerId, type MapPatternOptions } from '@/lib/mapSheet/mapSymbols'
import { areaSdfHatchColor } from '@/lib/mapSheet/symbolRaster'
import {
  isAreaPattern,
  LINE_MARKERS,
  styledAreaSymbol,
  styledLineSymbol,
  type AreaPattern,
  type LineDash,
  type LineMarkerKind,
  type OrganicHatchSettings,
  type SymbolStyle,
  type SymbolStyleDefaults,
} from '@/lib/mapSheet/symbolStyle'
import type { AreaSymbol, LineSymbol } from '@/lib/mapSheet/symbols'

/**
 * What a component's look can draw: a line its line style, width (points or metres on the ground)
 * and marks; an area its colour, opacity and pattern; a `plain` part (station ticks, culverts) only
 * its colour, line style, width and opacity.
 */
export type PlanLookKind = 'line' | 'area' | 'plain'

const DRAWN: Record<PlanLookKind, readonly (keyof SymbolStyle)[]> = {
  line: ['color', 'dash', 'dashPattern', 'width', 'opacity', 'widthM', 'marker'],
  area: ['color', 'opacity', 'pattern', 'patternColor', 'noFill', 'organic'],
  plain: ['color', 'dash', 'dashPattern', 'width', 'opacity'],
}

/** The part of a look the plan draws for a kind of component; the rest is not kept. */
export function drawnLook(style: SymbolStyle | undefined, kind: PlanLookKind): SymbolStyle {
  const kept: SymbolStyle = {}
  for (const key of DRAWN[kind]) if (style?.[key] !== undefined) Object.assign(kept, { [key]: style[key] })
  if (kept.dash === 'custom' && !kept.dashPattern) delete kept.dash
  if (kept.pattern === 'solid') delete kept.pattern
  if (!kept.pattern) {
    delete kept.patternColor
    delete kept.organic
  }
  return kept
}

/**
 * The feature properties a look adds beyond `DisplayStyleProps`: absent for a look that sets none,
 * so PGMaps default's features are what they were.
 */
export function lookProperties(style: SymbolStyle, shape: 'line' | 'area'): Record<string, unknown> {
  if (shape === 'line')
    return {
      ...(style.widthM !== undefined ? { widthM: style.widthM } : {}),
      ...(style.marker ? { markKind: style.marker } : {}),
    }
  return style.pattern && style.pattern !== 'solid'
    ? {
        areaPattern: style.pattern,
        ...(style.patternColor ? { patternColor: style.patternColor } : {}),
        ...(style.organic ? { organic: style.organic } : {}),
      }
    : {}
}

const text = (value: unknown, fallback: string) => (typeof value === 'string' ? value : fallback)
const number = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback

/** A dash key (`displayDashKey`) back as a look's line style. */
function dashOf(key: unknown): Pick<SymbolStyle, 'dash' | 'dashPattern'> {
  if (typeof key !== 'string') return {}
  if (key.startsWith('custom:')) {
    const lengths = key.slice(7).split(',').map(Number)
    return lengths.length >= 2 && lengths.every((v) => v > 0) ? { dash: 'custom', dashPattern: lengths } : {}
  }
  return { dash: key as LineDash }
}

const defaults = (label: string, color: string, width: number, opacity: number): SymbolStyleDefaults => ({
  label,
  color,
  pattern: 'solid',
  dash: 'solid',
  width,
  opacity,
})

/**
 * The sheet symbol a styled feature draws when its look has a pattern or marks, else null (the
 * feature is drawn from its plain properties as before). An area has no outline: the plan draws
 * none. Sizes are points.
 */
export function lookSymbol(properties: Record<string, unknown>): AreaSymbol | LineSymbol | null {
  const color = text(properties.color, '#111827')
  const label = text(properties.legendLabel, '')
  const opacity = number(properties.opacity, 1)
  if (properties.legendShape === 'area' && isAreaPattern(properties.areaPattern)) {
    const area = styledAreaSymbol(defaults(label, color, 0.75, opacity), {
      pattern: properties.areaPattern as AreaPattern,
      opacity,
      ...(typeof properties.patternColor === 'string' ? { patternColor: properties.patternColor } : {}),
      ...(properties.organic && typeof properties.organic === 'object'
        ? { organic: properties.organic as OrganicHatchSettings }
        : {}),
    })
    return { ...area, outline: [] }
  }
  if (properties.legendShape === 'line' && LINE_MARKERS.includes(properties.markKind as LineMarkerKind)) {
    const width = number(properties.widthPt, 0.75)
    return styledLineSymbol(defaults(label, color, width, opacity), {
      marker: properties.markKind as LineMarkerKind,
      ...dashOf(properties.dash),
    })
  }
  return null
}

/** A short key naming what a look symbol draws, for legend rows: its pattern tile or its mark. */
export function lookSymbolKey(symbol: AreaSymbol | LineSymbol): string {
  if (symbol.kind === 'area') return areaPatternId(symbol) ?? 'plain'
  const marker = symbol.markers?.[0]
  return `${marker ? lineMarkerId(marker) : 'plain'}-${symbol.layers.map((l) => l.dash?.join(',') ?? '').join('|')}`
}

/** The latitude of a geometry's first vertex: near enough for the Mercator scale across one road part. */
export function firstLatitude(geometry: GeoJSON.Geometry): number {
  let at: unknown = 'coordinates' in geometry ? geometry.coordinates : []
  while (Array.isArray(at) && Array.isArray(at[0])) at = at[0]
  return Array.isArray(at) && typeof at[1] === 'number' ? at[1] : 0
}

/** What a feature's look adds for MapLibre, and the symbol whose images it names. */
export interface MapLook {
  /** `pattern` (a coloured tile), or `sdfPattern` with its colour; `lineMarker`; `lineWidthM`. */
  properties: Record<string, unknown>
  symbol: AreaSymbol | LineSymbol | null
}

/**
 * The MapLibre properties of a styled feature's look. A width on the ground is divided by
 * cos(latitude) here, as `referenceLineWidth` expects, or Mercator would draw it 1.7× thin. A
 * one-colour hatch is an SDF pattern where `patterns.sdf` says so, drawn on a layer of its own.
 */
export function mapLookProperties(
  properties: Record<string, unknown>,
  geometry: GeoJSON.Geometry,
  patterns: MapPatternOptions = {},
): MapLook {
  const out: Record<string, unknown> = {}
  if (typeof properties.widthM === 'number')
    out.lineWidthM = properties.widthM / Math.cos((firstLatitude(geometry) * Math.PI) / 180)
  const symbol = lookSymbol(properties)
  if (symbol?.kind === 'area') {
    const sdf = patterns.sdf ? areaSdfHatchColor(symbol) : null
    const sdfPattern = sdf ? areaSdfPatternId(symbol) : null
    if (sdf && sdfPattern) Object.assign(out, { sdfPattern, sdfColor: sdf.color, sdfOpacity: sdf.opacity })
    else {
      const pattern = areaPatternId(symbol)
      if (pattern) out.pattern = pattern
    }
  }
  if (symbol?.kind === 'line' && symbol.markers?.[0]) out.lineMarker = lineMarkerId(symbol.markers[0])
  return { properties: out, symbol }
}

/**
 * Features with their looks made MapLibre properties, the symbols whose images they name added to
 * `symbols` by image id, and each marked line's marks as a feature of its own (`role: 'marks'`), so
 * one symbol layer places them along whole lines whatever source the line is drawn from. With
 * `marks` false a line keeps no marks (the selected centreline, drawn station by station, has its
 * marks drawn from the whole line instead).
 */
export function withMapLooks(
  features: readonly GeoJSON.Feature[],
  patterns: MapPatternOptions,
  symbols: { set(id: string, symbol: AreaSymbol | LineSymbol): unknown },
  { marks = true }: { marks?: boolean } = {},
): { features: GeoJSON.Feature[]; marks: GeoJSON.Feature[] } {
  const out: GeoJSON.Feature[] = [],
    marked: GeoJSON.Feature[] = []
  for (const feature of features) {
    const p = (feature.properties ?? {}) as Record<string, unknown>
    if (p.widthM === undefined && p.markKind === undefined && p.areaPattern === undefined) {
      out.push(feature)
      continue
    }
    const look = mapLookProperties(p, feature.geometry, patterns)
    const { lineMarker, ...drawn } = look.properties
    out.push({ ...feature, properties: { ...p, ...drawn } })
    if (look.symbol?.kind === 'area') {
      const id = (drawn.pattern ?? drawn.sdfPattern) as string | undefined
      if (id) symbols.set(id, look.symbol)
    }
    if (look.symbol?.kind === 'line' && typeof lineMarker === 'string' && marks) {
      symbols.set(lineMarker, look.symbol)
      marked.push({
        type: 'Feature',
        geometry: feature.geometry,
        properties: { role: 'marks', lineMarker, sortKey: p.sortKey ?? 0, alignmentId: p.alignmentId },
      })
    }
  }
  return { features: out, marks: marked }
}
