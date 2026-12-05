/**
 * A plot-book plan drawn in a plan display configuration (`plan-display.md`, **On plot-book
 * sheets**): the same styled features the live plan draws (`styledRoadFeatures`), written as SVG in
 * the sheet's own coordinates, with widths in points on paper, and a legend of what was drawn.
 *
 * Pure: no DOM or network access.
 */
import { textWidth } from '@/lib/mapSheet/textMetrics'
import { LINE_DASH_UNITS } from '@/lib/mapSheet/symbolStyle'
import { configurationById, classOf, resolveRoadStyles, resolveShading, type PlanDisplaySettings } from './planDisplay'
import { displayDashKey, styledRoadFeatures } from './planDisplayFeatures'
import type { Alignment, Coordinate, RoadAnalysis } from './types'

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
  /** Sheet units per point on paper. */
  unitsPerPt: number
}

export interface SheetDisplayEntry {
  label: string
  color: string
  shape: 'line' | 'area'
  dash: readonly number[] | null
}

/** The sheet's plan drawn in a configuration: road linework and shading, and the entries it drew. */
export function sheetDisplaySvg(input: SheetDisplayInput): { svg: string; legend: SheetDisplayEntry[] } {
  const configuration = configurationById(input.settings, input.configurationId)
  const classId = classOf(input.settings, input.alignment.id)?.id
  const styles = resolveRoadStyles(configuration, classId, 'selected')
  const parts = styledRoadFeatures({
    alignmentId: input.alignment.id,
    roadColor: '#d97706',
    selected: true,
    analysis: input.analysis,
    template: input.alignment.template,
    styles,
    configuration,
    shading: resolveShading(configuration),
    reach: input.reachM,
    rank: 0,
  })
  const legend = new Map<string, SheetDisplayEntry & { order: number }>()
  let order = 0
  const note = (entry: SheetDisplayEntry, interval?: unknown) => {
    const key = `${entry.label}|${entry.color}`
    // Attribute ranges in their intervals' order (no value last), after everything else.
    const rank = typeof interval !== 'number' ? order++ : 1e6 + (interval < 0 ? 1e6 : interval)
    if (!legend.has(key)) legend.set(key, { ...entry, order: rank })
  }
  const draw = (feature: GeoJSON.Feature) => {
    const p = (feature.properties ?? {}) as Record<string, unknown>
    const color = typeof p.color === 'string' ? p.color : '#111827'
    const opacity = typeof p.opacity === 'number' ? p.opacity : 1
    const label = typeof p.legendLabel === 'string' ? p.legendLabel : ''
    const g = feature.geometry
    if (g.type === 'Polygon' || g.type === 'MultiPolygon') {
      const polygons = g.type === 'Polygon' ? [g.coordinates] : g.coordinates
      const d = polygons.flatMap((rings) => rings.map((ring) => `${input.path(ring as Coordinate[])} Z`)).join(' ')
      if (label) note({ label, color, shape: 'area', dash: null }, p.interval)
      return `<path d="${d}" fill="${esc(color)}" fill-opacity="${opacity}" stroke="none"/>`
    }
    if (g.type === 'LineString' || g.type === 'MultiLineString') {
      const lines = g.type === 'LineString' ? [g.coordinates] : g.coordinates
      const width = (typeof p.widthPt === 'number' ? p.widthPt : 0.75) * input.unitsPerPt
      const dash = p.role === 'band' ? null : dashLengths(p.dash)
      if (label) note({ label, color, shape: p.role === 'band' ? 'area' : 'line', dash }, p.interval)
      return `<path d="${lines.map((l) => input.path(l as Coordinate[])).join(' ')}" fill="none" stroke="${esc(color)}" stroke-opacity="${opacity}" stroke-width="${width.toFixed(2)}"${p.role === 'band' ? ' stroke-linecap="butt"' : ''}${dash ? ` stroke-dasharray="${dash.map((v) => (v * width).toFixed(2)).join(' ')}"` : ''}/>`
    }
    return ''
  }
  const polygons = (features: readonly GeoJSON.Feature[]) =>
    features.filter((f) => f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon')
  const lines = (features: readonly GeoJSON.Feature[]) =>
    features.filter((f) => f.geometry.type === 'LineString' || f.geometry.type === 'MultiLineString')
  const ordered = [
    ...polygons(parts.corridor),
    ...parts.formation,
    ...polygons(parts.display),
    ...parts.edges,
    ...lines(parts.display).filter((f) => f.properties?.role === 'band'),
    ...parts.ditches,
    ...lines(parts.display).filter((f) => f.properties?.role !== 'band'),
    ...lines(parts.corridor),
  ]
  let svg = ordered.map(draw).join('')
  const centreline = styles.centreline
  if (centreline.visible) {
    const color = centreline.style.color ?? '#d97706'
    const width = (centreline.style.width ?? 3) * input.unitsPerPt
    const dash = dashLengths(displayDashKey(centreline.style))
    svg += `<path d="${input.path(input.analysis.stations.map((s) => s.coordinate))}" fill="none" stroke="${esc(color)}" stroke-width="${width.toFixed(2)}"${dash ? ` stroke-dasharray="${dash.map((v) => (v * width).toFixed(2)).join(' ')}"` : ''} data-role="centreline"/>`
    legend.set(`Centreline|${color}`, { label: 'Centreline', color, shape: 'line', dash, order: -1 })
  }
  // The centreline first, then the rest as drawn, then attribute ranges in order.
  const entries = [...legend.values()]
    .sort((a, b) => a.order - b.order)
    .map(({ label, color, shape, dash }) => ({ label, color, shape, dash }))
  return {
    svg: `<g data-role="plan-display" data-configuration="${esc(configuration.name)}">${svg}</g>`,
    legend: entries,
  }
}

/** One row of the drawn entries as swatches with their names. */
export function sheetDisplayLegendSvg(
  entries: readonly SheetDisplayEntry[],
  x: number,
  y: number,
  maxWidth: number,
  title: string,
): string {
  const size = 10
  let cx = x + textWidth(title, size) + 8
  const cy = y
  const parts = [`<text x="${x}" y="${y}" font-size="${size}" fill="#4b5563">${esc(title)}</text>`]
  for (const entry of entries) {
    const w = 18 + 4 + textWidth(entry.label, size) + 12
    // One row: what does not fit is named as left out rather than drawn over the scale note.
    if (cx + w > x + maxWidth) {
      parts.push(`<text x="${cx}" y="${cy}" font-size="${size}" fill="#4b5563">…</text>`)
      break
    }
    const swatch =
      entry.shape === 'area'
        ? `<rect x="${cx}" y="${cy - 8}" width="18" height="8" fill="${esc(entry.color)}" fill-opacity="0.8"/>`
        : `<line x1="${cx}" x2="${cx + 18}" y1="${cy - 4}" y2="${cy - 4}" stroke="${esc(entry.color)}" stroke-width="2"${entry.dash ? ` stroke-dasharray="${entry.dash.map((v) => v * 2).join(' ')}"` : ''}/>`
    parts.push(`${swatch}<text x="${cx + 22}" y="${cy}" font-size="${size}" fill="#111827">${esc(entry.label)}</text>`)
    cx += w
  }
  return `<g data-role="plan-display-legend">${parts.join('')}</g>`
}
