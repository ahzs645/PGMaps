/**
 * A plot-book plan drawn in a plan display configuration (`plan-display.md`, **On plot-book
 * sheets**): the same styled features the live plan draws (`styledRoadFeatures`), written as SVG in
 * the sheet's own coordinates, with widths in points on paper, a width on the ground at the sheet's
 * scale, patterns and marks through the sheet's own symbol drawing (`planDisplayLook.ts`), the other
 * roads in the frame in their non-selected look, and a legend of what was drawn.
 *
 * Pure: no DOM or network access.
 */
import { sheetSvgFragment } from '@/lib/mapSheet/renderSvg'
import { areaSymbolOps, lineSymbolOps, swatchOps, type AreaSymbol, type LineSymbol } from '@/lib/mapSheet/symbols'
import type { Point } from '@/lib/mapSheet/drawOps'
import { textWidth } from '@/lib/mapSheet/textMetrics'
import { LINE_DASH_UNITS } from '@/lib/mapSheet/symbolStyle'
import {
  classOf,
  classRank,
  configurationById,
  resolveRoadStyles,
  resolveShading,
  type PlanDisplayConfiguration,
  type PlanDisplaySettings,
  type PlanDisplayState,
} from './planDisplay'
import { displayDashKey, styledRoadFeatures, type RoadDisplayFeatures } from './planDisplayFeatures'
import { lookProperties, lookSymbol, lookSymbolKey } from './planDisplayLook'
import type { Alignment, Coordinate, RoadAnalysis, RoadStation } from './types'

const esc = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** A dash key's lengths in line widths, or none for a solid line. */
export function dashLengths(key: unknown): readonly number[] | null {
  if (typeof key !== 'string' || key === 'solid') return null
  if (key.startsWith('custom:')) {
    const lengths = key.slice(7).split(',').map(Number)
    return lengths.length >= 2 && lengths.every((v) => Number.isFinite(v) && v > 0) ? lengths : null
  }
  return LINE_DASH_UNITS[key as keyof typeof LINE_DASH_UNITS] ?? null
}

/** Another road on the sheet: its whole analysis, cut to the frame here. */
export interface SheetOtherRoad {
  alignment: Alignment
  analysis: RoadAnalysis
  /** The road's own colour (`distinctRoadColors`), for looks that leave the colour to the road. */
  color: string
}

export interface SheetDisplayInput {
  settings: PlanDisplaySettings | undefined
  /** The chapter's configuration id (`ReportChapter.planDisplayId`). */
  configurationId: string
  alignment: Alignment
  /** The stations of this sheet's window only. */
  analysis: RoadAnalysis
  /** Section reach, for a batter drawn out past it. */
  reachM: number
  /** A path through lon/lat points in the sheet's coordinates. */
  path: (points: readonly Coordinate[]) => string
  /** A lon/lat point in the sheet's coordinates. */
  project: (point: Coordinate) => readonly [number, number]
  /** Sheet units per point on paper. */
  unitsPerPt: number
  /** Sheet units per metre on the ground, at the sheet's scale. */
  unitsPerM: number
  /** Ids in the sheet's SVG start with this, so the book's sheets can share one document. */
  idPrefix: string
  /** The plan's frame in sheet units: other roads are drawn only where they cross it. */
  frame?: { left: number; top: number; width: number; height: number }
  /** Every other road with an analysis, drawn in its non-selected look within the frame. */
  otherRoads?: readonly SheetOtherRoad[]
}

export interface SheetDisplayEntry {
  label: string
  color: string
  shape: 'line' | 'area'
  dash: readonly number[] | null
  /** A pattern or marks, drawn as the swatch (`lookSymbol`). */
  symbol?: AreaSymbol | LineSymbol
}

/** Runs of stations whose points fall in the frame (grown by `margin`), each with one station either side. */
export function stationRunsInFrame(
  stations: readonly RoadStation[],
  project: SheetDisplayInput['project'],
  frame: NonNullable<SheetDisplayInput['frame']>,
  margin: number,
): RoadStation[][] {
  const inside = stations.map((s) => {
    const [x, y] = project(s.coordinate)
    return (
      x >= frame.left - margin &&
      x <= frame.left + frame.width + margin &&
      y >= frame.top - margin &&
      y <= frame.top + frame.height + margin
    )
  })
  const keep = inside.map((v, i) => v || inside[i - 1] === true || inside[i + 1] === true)
  const runs: RoadStation[][] = []
  let run: RoadStation[] = []
  stations.forEach((s, i) => {
    if (keep[i]) run.push(s)
    else if (run.length) {
      runs.push(run)
      run = []
    }
  })
  if (run.length) runs.push(run)
  return runs.filter((r) => r.length > 1)
}

interface SheetRoad {
  alignment: Alignment
  analysis: RoadAnalysis
  color: string
  state: PlanDisplayState
  rank: number
  /** Whether its centreline enters the frame itself, so the legend names it. */
  named: boolean
}

/** The sheet's plan drawn in a configuration: road linework and shading, and the entries it drew. */
export function sheetDisplaySvg(input: SheetDisplayInput): { svg: string; legend: SheetDisplayEntry[] } {
  const configuration = configurationById(input.settings, input.configurationId)
  const shading = resolveShading(configuration)
  const frame = input.frame
  // Other roads under the chapter's road, the classes in their order (first on top).
  const others: SheetRoad[] = frame
    ? (input.otherRoads ?? [])
        .filter((road) => road.alignment.id !== input.alignment.id)
        .flatMap((road) =>
          stationRunsInFrame(road.analysis.stations, input.project, frame, input.reachM * input.unitsPerM).map(
            (stations) => ({
              alignment: road.alignment,
              analysis: { ...road.analysis, stations },
              color: road.color,
              state: 'nonSelected' as const,
              rank: classRank(input.settings, road.alignment.id),
              // Drawn where its batters may reach the frame; named only where its line is seen.
              named: stationRunsInFrame(stations, input.project, frame, 0).length > 0,
            }),
          ),
        )
        .sort((a, b) => b.rank - a.rank)
    : []
  const roads: SheetRoad[] = [
    ...others,
    {
      alignment: input.alignment,
      analysis: input.analysis,
      color: '#d97706',
      state: 'selected',
      rank: -1000,
      named: true,
    },
  ]
  const legend = new Map<string, SheetDisplayEntry & { order: number }>()
  let order = 0
  const note = (entry: SheetDisplayEntry, interval?: unknown) => {
    const key = `${entry.label}|${entry.color}|${entry.symbol ? lookSymbolKey(entry.symbol) : ''}`
    // Attribute ranges in their intervals' order (no value last), after everything else.
    const rank = typeof interval !== 'number' ? order++ : 1e6 + (interval < 0 ? 1e6 : interval)
    if (!legend.has(key)) legend.set(key, { ...entry, order: rank })
  }
  let fragments = 0
  const fragment = (ops: Parameters<typeof sheetSvgFragment>[0]) =>
    sheetSvgFragment(ops, `${input.idPrefix}-${++fragments}-`)
  const points = (coordinates: readonly Coordinate[]): Point[] => coordinates.map((c) => [...input.project(c)] as Point)
  const lineParts = (g: GeoJSON.Geometry) =>
    (g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []) as Coordinate[][]
  const draw = (feature: GeoJSON.Feature) => {
    const p = (feature.properties ?? {}) as Record<string, unknown>
    const color = typeof p.color === 'string' ? p.color : '#111827'
    const opacity = typeof p.opacity === 'number' ? p.opacity : 1
    const label = typeof p.legendLabel === 'string' ? p.legendLabel : ''
    const symbol = lookSymbol(p) ?? undefined
    const g = feature.geometry
    if (g.type === 'Polygon' || g.type === 'MultiPolygon') {
      const polygons = g.type === 'Polygon' ? [g.coordinates] : g.coordinates
      if (label) note({ label, color, shape: 'area', dash: null, ...(symbol ? { symbol } : {}) }, p.interval)
      if (symbol?.kind === 'area')
        return fragment(
          areaSymbolOps(
            polygons.flatMap((rings) => rings.map((ring) => points(ring as Coordinate[]))),
            symbol,
            input.unitsPerPt,
          ),
        )
      const d = polygons.flatMap((rings) => rings.map((ring) => `${input.path(ring as Coordinate[])} Z`)).join(' ')
      return `<path d="${d}" fill="${esc(color)}" fill-opacity="${opacity}" stroke="none"/>`
    }
    if (g.type === 'LineString' || g.type === 'MultiLineString') {
      const lines = lineParts(g)
      const width =
        typeof p.widthM === 'number'
          ? p.widthM * input.unitsPerM
          : (typeof p.widthPt === 'number' ? p.widthPt : 0.75) * input.unitsPerPt
      const dash = p.role === 'band' ? null : dashLengths(p.dash)
      if (label)
        note(
          { label, color, shape: p.role === 'band' ? 'area' : 'line', dash, ...(symbol ? { symbol } : {}) },
          p.interval,
        )
      const stroke = `<path d="${lines.map((l) => input.path(l)).join(' ')}" fill="none" stroke="${esc(color)}" stroke-opacity="${opacity}" stroke-width="${width.toFixed(2)}"${p.role === 'band' ? ' stroke-linecap="butt"' : ''}${dash ? ` stroke-dasharray="${dash.map((v) => (v * width).toFixed(2)).join(' ')}"` : ''}/>`
      // Marks over the stroke, along each whole part, by the sheet's own marker drawing.
      return symbol?.kind === 'line'
        ? stroke + fragment(lineSymbolOps(lines.map(points), { ...symbol, layers: [] }, input.unitsPerPt))
        : stroke
    }
    return ''
  }
  const polygons = (features: readonly GeoJSON.Feature[]) =>
    features.filter((f) => f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon')
  const lines = (features: readonly GeoJSON.Feature[]) =>
    features.filter((f) => f.geometry.type === 'LineString' || f.geometry.type === 'MultiLineString')
  const parts: RoadDisplayFeatures[] = roads.map((road) => roadParts(road, configuration, shading, input))
  // Layer by layer, as the plan stacks its layers, each road under the next.
  const each = (pick: (part: RoadDisplayFeatures) => GeoJSON.Feature[]) => parts.flatMap(pick)
  const ordered = [
    ...each((p) => polygons(p.corridor)),
    ...each((p) => p.formation),
    ...each((p) => polygons(p.display)),
    ...each((p) => p.edges),
    ...each((p) => lines(p.display).filter((f) => f.properties?.role === 'band')),
    ...each((p) => p.ditches),
    ...each((p) => lines(p.display).filter((f) => f.properties?.role !== 'band')),
    ...each((p) => lines(p.corridor)),
  ]
  let svg = ordered.map(draw).join('')
  // The centrelines over everything, the chapter's road last.
  for (const road of roads) {
    const centreline = resolveRoadStyles(
      configuration,
      classOf(input.settings, road.alignment.id)?.id,
      road.state,
    ).centreline
    if (!centreline.visible) continue
    const color = centreline.style.color ?? road.color
    const selected = road.state === 'selected'
    const feature: GeoJSON.Feature = {
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: road.analysis.stations.map((s) => s.coordinate) },
      properties: {
        color,
        widthPt: centreline.style.width ?? (selected ? 3 : 1.875),
        dash: displayDashKey(centreline.style),
        legendShape: 'line',
        ...lookProperties(centreline.style, 'line'),
      },
    }
    const drawn = draw(feature)
    svg += selected ? drawn.replace('<path ', '<path data-role="centreline" ') : drawn
    const symbol = lookSymbol(feature.properties ?? {})
    // The chapter's road is the centreline; another road is named, each in its own colour.
    const label = selected ? 'Centreline' : road.alignment.name
    if (road.named && !legend.has(`${label}|${color}`))
      legend.set(`${label}|${color}`, {
        label,
        color,
        shape: 'line',
        dash: dashLengths(feature.properties?.dash),
        ...(symbol ? { symbol } : {}),
        order: selected ? -2 : -1,
      })
  }
  // The centreline first, then the rest as drawn, then attribute ranges in order.
  const entries = [...legend.values()]
    .sort((a, b) => a.order - b.order)
    .map(({ label, color, shape, dash, symbol }) => ({ label, color, shape, dash, ...(symbol ? { symbol } : {}) }))
  return {
    svg: `<g data-role="plan-display" data-configuration="${esc(configuration.name)}">${svg}</g>`,
    legend: entries,
  }
}

/** One road's styled parts in its state and class. */
function roadParts(
  road: SheetRoad,
  configuration: PlanDisplayConfiguration,
  shading: ReturnType<typeof resolveShading>,
  input: SheetDisplayInput,
): RoadDisplayFeatures {
  return styledRoadFeatures({
    alignmentId: road.alignment.id,
    roadColor: road.color,
    selected: road.state === 'selected',
    analysis: road.analysis,
    template: road.alignment.template,
    styles: resolveRoadStyles(configuration, classOf(input.settings, road.alignment.id)?.id, road.state),
    configuration,
    shading,
    reach: input.reachM,
    rank: road.rank,
  })
}

/** One row of the drawn entries as swatches with their names. */
/** How many of `entries` the one-row legend prints in `maxWidth` (`sheetDisplayLegendSvg`); the rest are left out. */
export function sheetDisplayLegendShown(
  entries: readonly SheetDisplayEntry[],
  maxWidth: number,
  title: string,
): number {
  const size = 10
  let used = textWidth(title, size) + 8
  let shown = 0
  for (const entry of entries) {
    const w = 18 + 4 + textWidth(entry.label, size) + 12
    if (used + w > maxWidth) break
    used += w
    shown++
  }
  return shown
}

export function sheetDisplayLegendSvg(
  entries: readonly SheetDisplayEntry[],
  x: number,
  y: number,
  maxWidth: number,
  title: string,
  idPrefix = 'plan-display-legend',
): string {
  const size = 10
  let cx = x + textWidth(title, size) + 8
  const cy = y
  const parts = [`<text x="${x}" y="${y}" font-size="${size}" fill="#4b5563">${esc(title)}</text>`]
  let swatches = 0
  for (const entry of entries) {
    const w = 18 + 4 + textWidth(entry.label, size) + 12
    // One row: what does not fit is named as left out rather than drawn over the scale note.
    if (cx + w > x + maxWidth) {
      parts.push(`<text x="${cx}" y="${cy}" font-size="${size}" fill="#4b5563">…</text>`)
      break
    }
    const swatch = entry.symbol
      ? sheetSvgFragment(swatchOps(entry.symbol, { x: cx, y: cy - 9, w: 18, h: 10 }, 1), `${idPrefix}-${++swatches}-`)
      : entry.shape === 'area'
        ? `<rect x="${cx}" y="${cy - 8}" width="18" height="8" fill="${esc(entry.color)}" fill-opacity="0.8"/>`
        : `<line x1="${cx}" x2="${cx + 18}" y1="${cy - 4}" y2="${cy - 4}" stroke="${esc(entry.color)}" stroke-width="2"${entry.dash ? ` stroke-dasharray="${entry.dash.map((v) => v * 2).join(' ')}"` : ''}/>`
    parts.push(`${swatch}<text x="${cx + 22}" y="${cy}" font-size="${size}" fill="#111827">${esc(entry.label)}</text>`)
    cx += w
  }
  return `<g data-role="plan-display-legend">${parts.join('')}</g>`
}
