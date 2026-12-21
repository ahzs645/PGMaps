import { RIPARIAN_KEY, type RiparianSymbol } from '../../lib/watershed/riparianPlan'
/** Legend entries derived from the same visible GeoJSON collections used by the plan renderer. */
import { CLEARING_LINE_COLOR } from './preparationFootprint'
import { lookSymbol, lookSymbolKey } from './planDisplayLook'
import { symbolKeyColor, type SheetSymbol } from '@/lib/mapSheet/symbols'
import { LINE_DASH_UNITS } from '@/lib/mapSheet/symbolStyle'
import { PLAN_SHEET_SYMBOLS, type PlanSheetKey } from './planSheetSymbols'
import { shortRoadNames } from './roadNames'
import { RIPARIAN_MAP_COLORS } from './riparian'
import type { Alignment, ContextFeature } from './types'

export type PlanLegendShape = 'line' | 'dashed-line' | 'circle' | 'square' | 'area'
export interface PlanLegendEntry {
  id: string
  label: string
  color: string
  shape: PlanLegendShape
  symbol?: string
  /** Dash and gap in line widths, matching the map's `line-dasharray`. */
  dash?: [number, number]
  /** A block sheet symbol: the legend draws its swatch with the sheet's own renderer. */
  sheetSymbol?: SheetSymbol
}
export interface PlanLegendSection {
  id: string
  title: string
  /** A line under the title, such as what the road is coloured by. */
  description?: string
  /** One control beside the title, such as going back from one cost row to the whole estimate. */
  action?: { label: string; onClick: () => void }
  /** A continuous colour ramp drawn above the entries, such as the road coloured by cost. */
  ramp?: PlanLegendRamp
  entries: PlanLegendEntry[]
}
export interface PlanLegendRamp {
  /** Evenly spaced stops, drawn left to right. */
  colors: readonly string[]
  /** Evenly spaced under the ramp: its start, middle and end. */
  ticks: ReadonlyArray<{ label: string; note?: string }>
  ariaLabel: string
}
export interface PlanLegendSources {
  roads: GeoJSON.FeatureCollection
  riparian?: GeoJSON.FeatureCollection
  context: GeoJSON.FeatureCollection
  corridor: GeoJSON.FeatureCollection
  formation: GeoJSON.FeatureCollection
  edges: GeoJSON.FeatureCollection
  ditches: GeoJSON.FeatureCollection
  /** The plan display's shading, slope stakes and code lines (`planDisplayFeatures.ts`). */
  display?: GeoJSON.FeatureCollection
  cable: GeoJSON.FeatureCollection
  structures: GeoJSON.FeatureCollection
  draft: GeoJSON.FeatureCollection
  section: GeoJSON.FeatureCollection
  ticks: GeoJSON.FeatureCollection
  overlay?: GeoJSON.FeatureCollection
  drainage?: GeoJSON.FeatureCollection
  groundDrainage?: GeoJSON.FeatureCollection
  swept?: GeoJSON.FeatureCollection
}

/** Dashed lines close in colour keep different patterns. Stream and road context differ in hue. */
export const PLAN_LINE_DASHES: Record<'context' | 'ditch' | 'cable' | 'overlay', [number, number]> = {
  context: [3, 2],
  ditch: [1, 1.5],
  cable: [2, 2],
  overlay: [3, 1],
}

export const PLAN_CONTEXT_STYLES: Record<ContextFeature['kind'], { label: string; color: string }> = {
  stream: { label: 'Streams', color: '#0284c7' },
  'existing-road': { label: 'Existing roads', color: '#52525b' },
  harvest: { label: 'Harvest areas', color: '#15803d' },
  avoid: { label: 'Review areas', color: '#be123c' },
}
/**
 * Drawn flow lines by zoom: [zoom, smallest contributing area as a multiple of the stream
 * threshold, smallest contributing width in cells]. Between stops the rest fade in. A width near
 * one cell is sheet flow that D8 routes in parallel strips down a smooth slope, not a channel; on
 * coarse terrain those strips pass the threshold a few hundred metres down and drew a line every
 * cell across the hillside. Diversions always show.
 */
export const STREAM_ZOOM_STOPS: readonly (readonly [zoom: number, thresholdRatio: number, widthCells: number])[] = [
  [12, 5, 3],
  [14.5, 2, 2],
  [16, 1, 0],
]
export const PLAN_DRAINAGE_STYLES: Record<string, { label: string; color: string; shape: PlanLegendShape }> = {
  'stream-existing': { label: 'Existing-ground drainage', color: '#38bdf8', shape: 'dashed-line' },
  'stream-design': { label: 'Design-surface drainage', color: '#0369a1', shape: 'line' },
  diversion: { label: 'Redirected flow', color: '#dc2626', shape: 'line' },
  pond: { label: 'New ponding', color: '#2563eb', shape: 'circle' },
  // Yellow, not amber: amber is the default road colour, the within-grade road class and "mostly cut".
  'low-point': { label: 'Cross-drain candidate', color: '#eab308', shape: 'circle' },
  'cross-drain-band': { label: 'Cross-drain candidate · flow leaves the road', color: '#eab308', shape: 'line' },
  catchment: { label: 'Selected upstream catchment', color: '#0891b2', shape: 'area' },
  watershed: { label: 'D8 watershed partitions', color: '#7c3aed', shape: 'area' },
  'pour-point': { label: 'Snapped drainage pour point', color: '#0891b2', shape: 'circle' },
}

/** Existing-ground drainage before the first peg (`groundDrainage.ts`), drawn apart from the road's check. */
export const GROUND_DRAINAGE_STYLES: Record<string, { label: string; color: string; shape: PlanLegendShape }> = {
  'ground-area': { label: 'Drainage analysis area', color: '#0f766e', shape: 'dashed-line' },
  'ground-stream': { label: 'Flow on existing ground', color: '#1d4ed8', shape: 'line' },
  'ground-watershed': { label: 'Watershed partitions', color: '#7c3aed', shape: 'area' },
  'ground-catchment': { label: 'Catchment above the outlet', color: '#0891b2', shape: 'area' },
  'ground-outlet-requested': { label: 'Outlet as picked', color: '#0891b2', shape: 'circle' },
  'ground-outlet': { label: 'Outlet snapped to flow', color: '#0e7490', shape: 'circle' },
}

/** A dash key (`displayDashKey`) as the legend's dash and gap; solid is none. */
function legendDash(key: string): [number, number] | undefined {
  if (key === 'solid') return undefined
  const lengths = key.startsWith('custom:')
    ? key.slice(7).split(',').map(Number)
    : (LINE_DASH_UNITS[key as keyof typeof LINE_DASH_UNITS] ?? undefined)
  return lengths && lengths.length >= 2 && lengths.every(Number.isFinite) ? [lengths[0], lengths[1]] : undefined
}

function geometryShape(feature: GeoJSON.Feature): PlanLegendShape | null {
  const geometry = feature.geometry
  if (geometry.type === 'LineString' && geometry.coordinates.length >= 2) return 'dashed-line'
  if (geometry.type === 'MultiLineString' && geometry.coordinates.some((line) => line.length >= 2)) return 'dashed-line'
  if (geometry.type === 'Point' && geometry.coordinates.length >= 2) return 'circle'
  if (geometry.type === 'MultiPoint' && geometry.coordinates.length > 0) return 'circle'
  return null
}

function overlayLabel(feature: GeoJSON.Feature, shape: PlanLegendShape): string {
  const p = feature.properties ?? {}
  switch (p.kind) {
    case 'complete-cost-path':
      return p.pathRole === 'loaded'
        ? 'Loaded material haul'
        : p.pathRole === 'return'
          ? 'Empty return route'
          : 'Reused access route'
    case 'reviewed-existing-road':
      return `Reviewed road${typeof p.label === 'string' ? ` · ${p.label}` : ''}`
    case 'fsr-target':
      return 'FSR connection target'
    case 'live-route-preview':
      return 'Live route preview'
    case 'peg-preview':
      return shape === 'circle' ? 'Proposed peg' : 'Proposed peg line'
    case 'radial-center':
      return 'Landing'
    case 'radial-spoke':
      if (shape === 'circle') return 'Selected spoke position'
      return p.status === 'clear'
        ? 'Landing spoke · sufficient clearance'
        : p.status === 'conflict'
          ? 'Landing spoke · clearance conflict'
          : 'Landing spoke · incomplete terrain'
    default:
      return typeof p.label === 'string' ? p.label : typeof p.name === 'string' ? p.name : 'Planning overlay'
  }
}

export function buildPlanLegend({
  sources,
  alignments,
  maxGradePercent,
  terrainOnly,
  showEarthwork,
  sheetSymbols = false,
  sheetSymbolSet,
  selection = false,
  draftPoints = false,
  editing = false,
  insertControls = false,
  crossingMarkers = false,
  curveLabels = false,
  curveHandle = false,
  cableCursor = false,
  cableSupports = false,
  roadsHeading,
}: {
  sources: PlanLegendSources
  alignments: readonly Alignment[]
  maxGradePercent: number
  terrainOnly: boolean
  showEarthwork: boolean
  /** The context is drawn with the block sheet's symbols, so the legend lists those. */
  sheetSymbols?: boolean
  /** The sheet symbols the plan draws, when a person's saved styles replace some (`planSheetSymbolSet`). */
  sheetSymbolSet?: { symbols: Record<PlanSheetKey, SheetSymbol>; wholeDeactivated: boolean }
  selection?: boolean
  draftPoints?: boolean
  editing?: boolean
  insertControls?: boolean
  crossingMarkers?: boolean
  curveLabels?: boolean
  /** The selected point's curve handle is on the plan. */
  curveHandle?: boolean
  cableCursor?: boolean
  cableSupports?: boolean
  /**
   * The roads section's heading, when the active road is coloured by something it should name, and
   * the ramp that its `legendRamp` segments are read off.
   */
  roadsHeading?: { title: string; description?: string; ramp?: PlanLegendRamp }
}): PlanLegendSection[] {
  const sections: PlanLegendSection[] = []
  const section = (id: string, title: string, description?: string) => {
    const entries = new Map<string, PlanLegendEntry>()
    const order = new Map<string, number>()
    let ramp: PlanLegendRamp | undefined
    return {
      /** Show a ramp above the entries; the section is listed even with no entries. */
      setRamp: (value: PlanLegendRamp) => {
        ramp = value
      },
      /** `rank` sorts the entries that carry one among themselves; the rest keep their places. */
      add: (entry: PlanLegendEntry, rank?: number) => {
        entries.set(entry.id, entry)
        if (rank !== undefined) order.set(entry.id, rank)
      },
      finish: () => {
        if (!entries.size && !ramp) return
        const list = [...entries.values()]
        const ranked = list.flatMap((entry, i) => (order.has(entry.id) ? [i] : []))
        const sorted = ranked.map((i) => list[i]).sort((a, b) => order.get(a.id)! - order.get(b.id)!)
        ranked.forEach((slot, j) => (list[slot] = sorted[j]))
        sections.push({ id, title, ...(description ? { description } : {}), ...(ramp ? { ramp } : {}), entries: list })
      },
    }
  }
  // The active road and how it is coloured, then the other roads under their own heading, so a
  // road's name never reads as one of the active road's classes.
  const roads = section('roads', roadsHeading?.title ?? 'Active road', roadsHeading?.description)
  const otherRoads = section('other-roads', 'Other roads')
  const names = new Map(shortRoadNames(alignments.map((road) => road.name)).map((name, i) => [alignments[i].id, name]))
  for (const feature of sources.roads.features) {
    if (geometryShape(feature) !== 'dashed-line') continue
    const p = feature.properties ?? {}
    if (p.selected) {
      // A segment read off the heading's ramp (the plan coloured by cost) is the ramp, not an entry.
      if (p.legendRamp === true && roadsHeading?.ramp) {
        roads.setRamp(roadsHeading.ramp)
        continue
      }
      const color = String(p.color)
      // A segment that names its own legend place (the plan coloured by cost) is listed by it.
      const rank = typeof p.legendOrder === 'number' && Number.isFinite(p.legendOrder) ? p.legendOrder : undefined
      roads.add(
        {
          id: `active-${color}`,
          color,
          shape: 'line',
          // A segment that names its own class (the plan coloured by grade) keeps that label.
          label: p.legendLabel
            ? String(p.legendLabel)
            : terrainOnly
              ? 'Terrain transect'
              : color === '#dc2626'
                ? `Over ${maxGradePercent}% grade`
                : color === '#9ca3af'
                  ? 'No terrain under it'
                  : 'Within grade',
        },
        rank,
      )
    } else {
      const alignment = alignments.find((road) => road.id === p.id)
      if (alignment)
        otherRoads.add({
          id: `alternative-${alignment.id}`,
          color: String(p.color),
          shape: 'line',
          label: names.get(alignment.id)!,
        })
    }
  }
  roads.finish()
  otherRoads.finish()
  const context = section('context', 'Map context')
  const sheetSet = sheetSymbolSet?.symbols ?? PLAN_SHEET_SYMBOLS
  const sheetEntry = (key: PlanSheetKey) => {
    const symbol = sheetSet[key]
    context.add({
      id: `sheet-${key}`,
      label: symbol.label,
      color: symbolKeyColor(symbol),
      shape: symbol.kind === 'area' ? 'area' : 'line',
      sheetSymbol: symbol,
    })
  }
  for (const feature of sources.context.features) {
    const sheetKey = feature.properties?.sheetKey as PlanSheetKey | null | undefined
    if (sheetSymbols && sheetKey && PLAN_SHEET_SYMBOLS[sheetKey]) {
      const deactivated = feature.properties?.sheetDeactivated === true
      // A deactivated road with a style of its own draws with that alone, so only it is listed.
      if (!(deactivated && sheetSymbolSet?.wholeDeactivated)) sheetEntry(sheetKey)
      if (deactivated) sheetEntry('deactivated')
      continue
    }
    const band = feature.properties?.riparianBand as keyof typeof RIPARIAN_MAP_COLORS | undefined
    if (band && RIPARIAN_MAP_COLORS[band]) {
      context.add({
        id: `riparian-${band}`,
        label:
          band === 'uncertain'
            ? 'Riparian extent unresolved · horizontal screen'
            : `Riparian ${band} · preliminary horizontal screen`,
        color: RIPARIAN_MAP_COLORS[band],
        shape: 'area',
      })
      continue
    }
    const kind = feature.properties?.kind as ContextFeature['kind']
    if (kind === 'stream' && sources.riparian?.features.length) continue
    const style = PLAN_CONTEXT_STYLES[kind]
    if (!style) continue
    const area = feature.geometry.type === 'Polygon' || feature.geometry.type === 'MultiPolygon'
    const history = feature.properties
    if (typeof history?.historyKey === 'string' && typeof history.historyColor === 'string') {
      const dash: [number, number] =
        Array.isArray(history.historyDash) &&
        history.historyDash.length === 2 &&
        history.historyDash.every((value: unknown) => typeof value === 'number' && Number.isFinite(value))
          ? [history.historyDash[0], history.historyDash[1]]
          : PLAN_LINE_DASHES.context
      context.add({
        id: `history-${kind}-${history.historyKey}`,
        label: String(history.historyLabel),
        color: history.historyColor,
        shape: area ? 'area' : dash[1] === 0 ? 'line' : 'dashed-line',
        ...(area ? {} : { dash }),
      })
      continue
    }
    context.add({
      id: `context-${kind}-${area ? 'area' : 'line'}`,
      label: style.label,
      color: style.color,
      shape: area ? 'area' : 'dashed-line',
      dash: PLAN_LINE_DASHES.context,
    })
  }
  context.finish()
  const streams = section('riparian', 'Riparian classes · horizontal screen')
  for (const f of sources.riparian?.features ?? []) {
    const symbol = f.properties?.symbol as RiparianSymbol
    if (RIPARIAN_KEY[symbol]) streams.add({ id: 'class-' + symbol, ...RIPARIAN_KEY[symbol] })
  }
  streams.finish()
  const earthwork = section('earthwork', 'Earthwork')
  // Each feature carries its look and name (`styledRoadFeatures`); features drawn before the plan
  // display (and tests' plain collections) fall back to the plan's old colours and names.
  const look = (feature: GeoJSON.Feature, color: string) => {
    const p = feature.properties ?? {}
    const dashKey = typeof p.dash === 'string' ? p.dash : undefined
    const dash = dashKey ? legendDash(dashKey) : undefined
    return { color: typeof p.color === 'string' ? p.color : color, dash }
  }
  // A look with a pattern or marks keys as its own symbol (`planDisplayLook.ts`), as the plan draws it.
  const patterned = (feature: GeoJSON.Feature) => {
    const symbol = lookSymbol(feature.properties ?? {})
    return symbol ? { sheetSymbol: symbol, key: `-${lookSymbolKey(symbol)}` } : null
  }
  const lineEntry = (
    id: string,
    label: string,
    feature: GeoJSON.Feature,
    color: string,
    fallbackDash?: [number, number],
  ) => {
    const { color: drawn, dash } = look(feature, color)
    const pattern = dash === undefined ? fallbackDash : dash
    const marked = patterned(feature)
    earthwork.add({
      id: `${id}-${drawn}-${pattern?.join(',') ?? 'solid'}${marked?.key ?? ''}`,
      label,
      color: drawn,
      ...(pattern ? { shape: 'dashed-line' as const, dash: pattern } : { shape: 'line' as const }),
      ...(marked ? { sheetSymbol: marked.sheetSymbol } : {}),
    })
  }
  if (showEarthwork && !terrainOnly) {
    for (const feature of sources.corridor.features) {
      const p = feature.properties ?? {}
      if (p.role === 'clearing') {
        lineEntry('clearing', 'Clearing limit', feature, CLEARING_LINE_COLOR, [4, 2])
        continue
      }
      const beyond = p.beyond === true
      const color = String(p.color)
      const hatched = patterned(feature)
      earthwork.add({
        id: beyond ? 'reach' : `corridor-${color}-${String(p.legendLabel ?? '')}${hatched?.key ?? ''}`,
        ...(hatched && !beyond ? { sheetSymbol: hatched.sheetSymbol } : {}),
        color,
        shape: beyond ? 'dashed-line' : 'square',
        label: beyond
          ? 'Batter past section reach'
          : typeof p.legendLabel === 'string'
            ? p.legendLabel
            : color === '#d97706'
              ? 'Mostly cut'
              : 'Mostly fill',
      })
    }
    for (const feature of sources.formation.features) {
      const color = typeof feature.properties?.color === 'string' ? feature.properties.color : '#fef3c7'
      const hatched = patterned(feature)
      earthwork.add({
        id: `formation-${color}${hatched?.key ?? ''}`,
        label: 'Formation surface',
        color,
        shape: 'square',
        ...(hatched ? { sheetSymbol: hatched.sheetSymbol } : {}),
      })
    }
    for (const feature of sources.edges.features) lineEntry('edge', 'Formation edge', feature, '#78716c')
    for (const feature of sources.ditches.features)
      lineEntry('ditch', 'Ditch bottom', feature, '#0f766e', PLAN_LINE_DASHES.ditch)
    // Attribute ranges in their intervals' order (no value last), not the order they meet the road.
    const rangeOrder = (f: GeoJSON.Feature) => {
      const i = f.properties?.interval
      return typeof i !== 'number' ? -1 : i < 0 ? Number.MAX_SAFE_INTEGER : i
    }
    const displayed = [...(sources.display?.features ?? [])].sort((a, b) => rangeOrder(a) - rangeOrder(b))
    for (const feature of displayed) {
      const p = feature.properties ?? {}
      if (typeof p.legendLabel !== 'string' || typeof p.color !== 'string' || p.role === 'marks') continue
      if (p.role === 'line') lineEntry(`display-${p.legendLabel}`, p.legendLabel, feature, p.color)
      else {
        const hatched = patterned(feature)
        earthwork.add({
          id: `display-${p.role}-${p.legendLabel}-${p.color}${hatched?.key ?? ''}`,
          label: p.legendLabel,
          color: p.color,
          shape: p.legendShape === 'line' ? 'line' : 'square',
          ...(hatched ? { sheetSymbol: hatched.sheetSymbol } : {}),
        })
      }
    }
  }
  earthwork.finish()
  const structures = section('structures', 'Structures & cables')
  for (const feature of sources.structures.features) {
    const color = String(feature.properties?.color)
    structures.add({
      id: `culvert-${color}`,
      label: feature.properties?.selected
        ? 'Selected culvert'
        : color === '#d97706'
          ? 'Culvert · review flags'
          : 'Culvert',
      color,
      shape: 'line',
      symbol: 'Ø',
    })
  }
  if (sources.cable.features.length)
    structures.add({
      id: 'cable',
      label: 'D-line / cable',
      color: '#7c3aed',
      shape: 'dashed-line',
      dash: PLAN_LINE_DASHES.cable,
    })
  if (cableSupports)
    structures.add({ id: 'cable-support', label: 'Yarder / tailhold', color: '#7c3aed', shape: 'square', symbol: 'Y' })
  if (cableCursor) structures.add({ id: 'cable-cursor', label: 'D-line position', color: '#6d28d9', shape: 'circle' })
  structures.finish()
  const drainage = section('drainage', 'Drainage analysis')
  for (const feature of sources.drainage?.features ?? []) {
    // A cross-drain tick is the same site as its band; the band's row explains both.
    if (feature.properties?.legend === false) continue
    const role = feature.properties?.role
    const shape =
      (role === 'catchment' || role === 'watershed') && ['Polygon', 'MultiPolygon'].includes(feature.geometry.type)
        ? 'area'
        : geometryShape(feature)
    if (!shape) continue
    const style =
      PLAN_DRAINAGE_STYLES[String(role)] ??
      (shape === 'circle'
        ? role === 'pond'
          ? PLAN_DRAINAGE_STYLES.pond
          : role === 'low-point'
            ? PLAN_DRAINAGE_STYLES['low-point']
            : { label: 'Drainage review point', color: '#dc2626', shape: 'circle' as const }
        : role === 'stream-existing'
          ? PLAN_DRAINAGE_STYLES['stream-existing']
          : role === 'diversion'
            ? PLAN_DRAINAGE_STYLES.diversion
            : role === 'stream-design'
              ? PLAN_DRAINAGE_STYLES['stream-design']
              : { label: 'Drainage flow', color: '#0369a1', shape: 'line' as const })
    drainage.add({ id: `drainage-${role}-${shape}`, ...style })
  }
  drainage.finish()
  const ground = section('ground-drainage', 'Existing-ground drainage')
  for (const feature of sources.groundDrainage?.features ?? []) {
    const role = String(feature.properties?.role)
    const style = GROUND_DRAINAGE_STYLES[role]
    if (style) ground.add({ id: `ground-drainage-${role}`, ...style })
  }
  ground.finish()
  const swept = section('swept', 'Design vehicle swept path')
  const roles = new Set((sources.swept?.features ?? []).map((f) => String(f.properties?.role)))
  if (roles.has('swept-wheels'))
    swept.add({ id: 'swept-wheels', label: 'Outer wheel paths', color: '#ea580c', shape: 'line' })
  if (roles.has('swept-body'))
    swept.add({ id: 'swept-body', label: 'Body and load overhang', color: '#7c3aed', shape: 'dashed-line' })
  if (roles.has('swept-deficit'))
    swept.add({
      id: 'swept-deficit',
      label: 'Wheels outside formation less clearance',
      color: '#dc2626',
      shape: 'line',
    })
  if (roles.has('swept-area')) swept.add({ id: 'swept-area', label: 'Swept area', color: '#7c3aed', shape: 'area' })
  if (roles.has('vehicle-outline'))
    swept.add({ id: 'vehicle-outline', label: 'Design vehicle', color: '#0f172a', shape: 'line' })
  if (roles.has('vehicle-trace'))
    swept.add({ id: 'vehicle-trace', label: 'Steer path and traced points', color: '#0891b2', shape: 'line' })
  if (roles.has('vehicle-template'))
    swept.add({ id: 'vehicle-template', label: 'Turning template circles', color: '#475569', shape: 'dashed-line' })
  if (roles.has('vehicle-lock'))
    swept.add({ id: 'vehicle-lock', label: 'Beyond the steering lock', color: '#dc2626', shape: 'line' })
  swept.finish()
  const overlays = section('overlays', 'Planning overlays')
  for (const feature of sources.overlay?.features ?? []) {
    const shape = geometryShape(feature)
    if (!shape) continue
    const color = typeof feature.properties?.color === 'string' ? feature.properties.color : '#7c3aed'
    const label = overlayLabel(feature, shape)
    overlays.add({ id: JSON.stringify([label, color, shape]), label, color, shape, dash: PLAN_LINE_DASHES.overlay })
  }
  overlays.finish()
  const controls = section('controls', 'Stations & controls')
  if (sources.section.features.length)
    controls.add({ id: 'station', label: 'Selected station', color: '#e11d48', shape: 'line' })
  if (sources.ticks.features.length)
    controls.add({ id: 'ticks', label: 'Station ticks', color: '#1c1917', shape: 'line' })
  if (selection) controls.add({ id: 'selection', label: 'Selected road feature', color: '#e11d48', shape: 'line' })
  if (crossingMarkers)
    controls.add({ id: 'crossing', label: 'Stream crossing review', color: '#0284c7', shape: 'square', symbol: '≈' })
  if (curveLabels)
    controls.add({
      id: 'curve-label',
      label: 'Horizontal curve radius',
      color: '#7c3aed',
      shape: 'square',
      symbol: 'R',
    })
  if (editing)
    controls.add({ id: 'controls', label: 'Horizontal control points', color: '#d97706', shape: 'circle', symbol: '1' })
  if (insertControls)
    controls.add({ id: 'insert', label: 'Drag to bend the road', color: '#2563eb', shape: 'circle', symbol: '+' })
  if (curveHandle)
    controls.add({ id: 'curve-handle', label: "Drag to change the curve's radius", color: '#7c3aed', shape: 'circle' })
  if (draftPoints || sources.draft.features.length)
    controls.add({
      id: 'draft',
      label: 'Drawing preview',
      color: '#0d9488',
      shape: sources.draft.features.length ? 'dashed-line' : 'circle',
    })
  controls.finish()
  return sections
}
