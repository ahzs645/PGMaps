/**
 * How the VIA report's maps draw the existing openings (the scene's `harvested` targets): in one colour as before, or
 * coloured by harvest age, and all of them or only those on the near side of a cut-off. Display only: nothing here
 * changes line c, the run or a figure, and each legend row says what its openings are, so a map that leaves some out
 * says so in its own legend. No DOM or network access.
 */
import { HARVEST_AGE_COLORS, harvestHistoryStyle } from '@/lib/forestry/bcHarvest'
import type { AreaSymbol } from '@/lib/mapSheet/symbols'
import type { PolygonGeometry } from './visibility'

/** The maps an openings style can be set on. The figure page's location map draws no openings unless it is chosen. */
export type OpeningsMapId = 'overview' | 'location' | 'sheet' | 'figure-location'
export const OPENINGS_MAPS: ReadonlyArray<{ id: OpeningsMapId; label: string; hint: string }> = [
  { id: 'overview', label: 'Overview map', hint: 'The blocks, viewpoints and inventory on one map.' },
  { id: 'location', label: 'Location maps', hint: 'One per viewpoint, with its view wedge.' },
  { id: 'sheet', label: 'Overview sheet (11 × 17)', hint: 'The landscape topographic sheet or the portrait end map.' },
  {
    id: 'figure-location',
    label: 'Figure page location map',
    hint: 'The environmental assessment figure page’s location map, which draws no openings unless chosen here.',
  },
]

/**
 * - `one`: every opening drawn alike, as the maps always have.
 * - `age-classes`: the road designer's harvest age classes (0–10, 11–30 and over 30 years), read through the shared
 *   `harvestHistoryStyle`.
 * - `green-up`: within the scene's green-up age, or past it.
 * - `counted`: whether the run's rule (`alterationWeight`) still counts the opening in line c, field checks and
 *   supplied recovery estimates included.
 * - `breaks`: classes at the years the person types.
 */
export type OpeningsColouring = 'one' | 'age-classes' | 'green-up' | 'counted' | 'breaks'
export const OPENINGS_COLOURINGS: ReadonlyArray<{ id: OpeningsColouring; label: string }> = [
  { id: 'one', label: 'One colour' },
  { id: 'age-classes', label: 'By age: 0–10, 11–30, over 30 years' },
  { id: 'green-up', label: 'By the green-up age: within it or past it' },
  { id: 'counted', label: 'Counted in line c, or greened up' },
  { id: 'breaks', label: 'By age, at years I choose' },
]

/** Which openings are drawn: all, or only those harvested on the near side of a cut-off. */
export type OpeningsCutoff =
  | { kind: 'none' }
  | { kind: 'green-up' }
  | { kind: 'counted' }
  | { kind: 'age'; years: number }
  | { kind: 'year'; year: number }
export const OPENINGS_CUTOFFS: ReadonlyArray<{ id: OpeningsCutoff['kind']; label: string }> = [
  { id: 'none', label: 'All existing openings' },
  { id: 'green-up', label: 'Within the green-up age' },
  { id: 'counted', label: 'Only those counted in line c' },
  { id: 'age', label: 'Harvested within a number of years' },
  { id: 'year', label: 'Harvested in or after a year' },
]

export interface OpeningsMapOptions {
  colouring: OpeningsColouring
  /** `breaks`: each class's oldest age, years, ascending; the last class is everything older. */
  breaks: readonly number[]
  cutoff: OpeningsCutoff
  /** Openings with no recorded harvest year (or one after the assessment year): drawn in their own grey, or left out. */
  unknownYear: 'show' | 'hide'
  /** The maps this style is drawn on; every other map draws its openings as it always has. */
  maps: readonly OpeningsMapId[]
}

export const DEFAULT_AGE_BREAKS: readonly number[] = [10, 20, 30]
/** At most this many typed breaks, so the legend stays a legend (seven classes and the unknown row). */
export const MAX_AGE_BREAKS = 6
export const DEFAULT_OPENINGS_MAP_OPTIONS: OpeningsMapOptions = {
  colouring: 'one',
  breaks: DEFAULT_AGE_BREAKS,
  cutoff: { kind: 'none' },
  unknownYear: 'show',
  maps: ['overview', 'location', 'sheet'],
}

/** What the ages are counted from: the scene's assessment year and its green-up age. */
export interface OpeningsContext {
  referenceYear: number
  greenUpAgeYears: number
}

/** One existing opening as the maps receive it. */
export interface MapOpening {
  name: string
  geometry: PolygonGeometry
  /** Its recorded harvest year; null when none. */
  harvestYear?: number | null
  /** Whether the run's rule (`alterationWeight`) counts it in line c in the assessment year. */
  counted?: boolean
}

export interface OpeningsMapStyle {
  options: OpeningsMapOptions
  context: OpeningsContext
}

export interface OpeningGroup {
  /** Stable within a style: the legend keys a row by it. */
  key: string
  symbol: AreaSymbol
  openings: MapOpening[]
}

/** True when the options draw every map exactly as before they existed. */
export function isDefaultOpeningsOptions(options: OpeningsMapOptions): boolean {
  const defaultMaps = DEFAULT_OPENINGS_MAP_OPTIONS.maps
  return (
    options.colouring === 'one' &&
    options.cutoff.kind === 'none' &&
    options.unknownYear === 'show' &&
    options.maps.length === defaultMaps.length &&
    defaultMaps.every((id) => options.maps.includes(id))
  )
}

/** The options as a key for the report's picture cache; '' for the default, so earlier keys hold. */
export function openingsOptionsKey(style: OpeningsMapStyle | undefined): string {
  if (!style || isDefaultOpeningsOptions(style.options)) return ''
  const { options, context } = style
  return JSON.stringify({
    c: options.colouring,
    b: options.colouring === 'breaks' ? options.breaks : undefined,
    x: options.cutoff,
    u: options.unknownYear,
    m: [...options.maps].sort(),
    y: context.referenceYear,
    g: context.greenUpAgeYears,
  })
}

/**
 * Typed breaks, "5, 10, 20": whole years from 1 to 200, ascending and distinct, at most `MAX_AGE_BREAKS`. Returns the
 * breaks, or why they were refused.
 */
export function parseAgeBreaks(text: string): { breaks: number[] } | { error: string } {
  const parts = text
    .split(/[\s,;]+/)
    .map((part) => part.trim())
    .filter(Boolean)
  if (!parts.length) return { error: 'Type at least one age, in years.' }
  if (parts.length > MAX_AGE_BREAKS) return { error: `At most ${MAX_AGE_BREAKS} ages.` }
  const breaks: number[] = []
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return { error: `“${part}” is not a whole number of years.` }
    const value = Number(part)
    if (value < 1 || value > 200) return { error: 'Each age is from 1 to 200 years.' }
    if (breaks.length && value <= breaks[breaks.length - 1])
      return { error: 'Type the ages from youngest to oldest, each once.' }
    breaks.push(value)
  }
  return { breaks }
}

const knownAge = (opening: MapOpening, context: OpeningsContext): number | null =>
  opening.harvestYear != null && Number.isFinite(opening.harvestYear) && opening.harvestYear <= context.referenceYear
    ? context.referenceYear - opening.harvestYear
    : null

/** Whether the cut-off keeps an opening; null when it cannot say (no usable harvest year). */
function withinCutoff(opening: MapOpening, cutoff: OpeningsCutoff, context: OpeningsContext): boolean | null {
  if (cutoff.kind === 'none') return true
  if (cutoff.kind === 'counted') return opening.counted !== false
  const age = knownAge(opening, context)
  if (age === null) return null
  if (cutoff.kind === 'green-up') return age < context.greenUpAgeYears
  if (cutoff.kind === 'age') return age <= cutoff.years
  return opening.harvestYear! >= cutoff.year
}

/** The cut-off as words after an opening's label, "harvested 2007 or later"; '' when there is none. */
export function cutoffWords(cutoff: OpeningsCutoff, context: OpeningsContext): string {
  const { referenceYear: year, greenUpAgeYears: g } = context
  if (cutoff.kind === 'none') return ''
  if (cutoff.kind === 'counted') return 'still counted in line c'
  if (cutoff.kind === 'green-up') return `harvested ${year - g + 1} or later (within the ${g}-year green-up age)`
  if (cutoff.kind === 'age') return `harvested ${year - cutoff.years} or later`
  return `harvested ${cutoff.year} or later`
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const hex = (values: number[]) => `#${values.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`
/** The young-to-old ramp: the designer's recent, medium and older colours, joined. */
const AGE_RAMP = [HARVEST_AGE_COLORS.recent, HARVEST_AGE_COLORS.medium, HARVEST_AGE_COLORS.older]
/** `count` colours along the age ramp, youngest first. */
export function ageRamp(count: number): string[] {
  if (count <= 1) return [AGE_RAMP[0]]
  return Array.from({ length: count }, (_, i) => {
    const t = (i / (count - 1)) * (AGE_RAMP.length - 1)
    const lower = Math.min(AGE_RAMP.length - 2, Math.floor(t))
    const f = t - lower
    const [a, b] = [rgb(AGE_RAMP[lower]), rgb(AGE_RAMP[lower + 1])]
    return hex(a.map((value, j) => value + (b[j] - value) * f))
  })
}

/** The map's own opening symbol, in another colour and with another label: its white halo and its weights kept. */
export function recolouredOpening(base: AreaSymbol, color: string, label: string): AreaSymbol {
  const halo = (value: string) => ['#fff', '#ffffff', 'white'].includes(value.toLowerCase())
  return {
    ...base,
    label,
    ...(base.fill !== undefined ? { fill: color } : {}),
    ...(base.hatches
      ? { hatches: base.hatches.map((hatch) => ({ ...hatch, stroke: { ...hatch.stroke, color } })) }
      : {}),
    outline: base.outline.map((layer) => (halo(layer.color) ? layer : { ...layer, color })),
  }
}

interface Classed {
  key: string
  label: string
  color: string
}

/** The class each colouring puts an opening in, or null for the grey unknown row. */
function classOf(opening: MapOpening, options: OpeningsMapOptions, context: OpeningsContext): Classed | null {
  const year = context.referenceYear
  const g = context.greenUpAgeYears
  if (options.colouring === 'counted')
    return opening.counted !== false
      ? { key: 'counted', label: 'Opening still counted in line c', color: HARVEST_AGE_COLORS.recent }
      : { key: 'greened', label: 'Opening greened up (not counted)', color: HARVEST_AGE_COLORS.older }
  const age = knownAge(opening, context)
  if (age === null) return null
  if (options.colouring === 'age-classes') {
    // The shared rule decides the class; the label names the years against the assessment year.
    const style = harvestHistoryStyle(
      { source: 'user', yearMethod: 'reported-year', startYear: opening.harvestYear!, endYear: opening.harvestYear! },
      year,
    )
    const words: Record<string, string> = {
      recent: `Opening harvested 0–10 years before ${year}`,
      medium: `Opening harvested 11–30 years before ${year}`,
      older: `Opening harvested over 30 years before ${year}`,
    }
    return words[style.key] ? { key: style.key, label: words[style.key], color: style.color } : null
  }
  if (options.colouring === 'green-up')
    return age < g
      ? {
          key: 'within',
          label: `Opening harvested ${year - g + 1}–${year} (within the ${g}-year green-up age)`,
          color: HARVEST_AGE_COLORS.recent,
        }
      : {
          key: 'past',
          label: `Opening harvested ${year - g} or earlier (past the green-up age)`,
          color: HARVEST_AGE_COLORS.older,
        }
  // Typed breaks: 0–b1, b1+1–b2, …, over the last.
  const breaks = options.breaks.length ? options.breaks : DEFAULT_AGE_BREAKS
  const colors = ageRamp(breaks.length + 1)
  const index = breaks.findIndex((limit) => age <= limit)
  const at = index === -1 ? breaks.length : index
  const from = at === 0 ? 0 : breaks[at - 1] + 1
  const label =
    at === breaks.length
      ? `Opening harvested over ${breaks[breaks.length - 1]} years before ${year}`
      : `Opening harvested ${from}–${breaks[at]} years before ${year}`
  return { key: `age-${at}`, label, color: colors[at] }
}

/** The order each colouring keys its classes in, youngest first. */
function classOrder(options: OpeningsMapOptions): string[] {
  if (options.colouring === 'counted') return ['counted', 'greened']
  if (options.colouring === 'age-classes') return ['recent', 'medium', 'older']
  if (options.colouring === 'green-up') return ['within', 'past']
  const breaks = options.breaks.length ? options.breaks : DEFAULT_AGE_BREAKS
  return Array.from({ length: breaks.length + 1 }, (_, i) => `age-${i}`)
}

/**
 * The openings a map draws, grouped by the symbol each takes, in legend order. A map the style is not set on draws
 * its openings as it always has (`base`, one group), except the figure page's location map, which draws none.
 */
export function openingGroups(
  openings: readonly MapOpening[],
  base: AreaSymbol,
  map: OpeningsMapId,
  style: OpeningsMapStyle | undefined,
): OpeningGroup[] {
  const applies = !!style && style.options.maps.includes(map)
  if (!applies)
    return map === 'figure-location' || !openings.length ? [] : [{ key: 'all', symbol: base, openings: [...openings] }]
  const { options, context } = style!
  const unknownLabel = (anyLater: boolean) =>
    `${base.label}, harvest year not recorded${anyLater ? ` or after ${context.referenceYear}` : ''}`
  // Only a colouring or cut-off that reads an age needs a harvest year; the counted rule counts an undated opening whole.
  const needsAge =
    (options.colouring !== 'one' && options.colouring !== 'counted') ||
    options.cutoff.kind === 'green-up' ||
    options.cutoff.kind === 'age' ||
    options.cutoff.kind === 'year'
  const kept: MapOpening[] = []
  const unknown: MapOpening[] = []
  let droppedUndated = false
  for (const opening of openings) {
    if (withinCutoff(opening, options.cutoff, context) === false) continue
    const undated = knownAge(opening, context) === null
    if (undated && needsAge) {
      if (options.unknownYear === 'show') unknown.push(opening)
      continue
    }
    if (undated && options.unknownYear === 'hide') {
      droppedUndated = true
      continue
    }
    kept.push(opening)
  }
  const later = unknown.some((opening) => opening.harvestYear != null && opening.harvestYear > context.referenceYear)
  const unknownGroup: OpeningGroup[] = unknown.length
    ? [
        {
          key: 'unknown',
          symbol: recolouredOpening(base, HARVEST_AGE_COLORS.unknown, unknownLabel(later)),
          openings: unknown,
        },
      ]
    : []
  // A row whose undated openings were left out says its openings all have a recorded year.
  const recorded = (label: string) => (droppedUndated ? `${label} (harvest year recorded)` : label)

  if (options.colouring === 'one') {
    if (!kept.length) return unknownGroup
    const words = cutoffWords(options.cutoff, context)
    const label = recorded(words ? `${base.label}, ${words}` : base.label)
    return [{ key: 'one', symbol: label === base.label ? base : { ...base, label }, openings: kept }, ...unknownGroup]
  }

  const byKey = new Map<string, OpeningGroup>()
  for (const opening of kept) {
    const classed = classOf(opening, options, context)
    if (!classed) continue
    const group = byKey.get(classed.key)
    if (group) group.openings.push(opening)
    else
      byKey.set(classed.key, {
        key: classed.key,
        symbol: recolouredOpening(base, classed.color, recorded(classed.label)),
        openings: [opening],
      })
  }
  const groups = classOrder(options).flatMap((key) => (byKey.has(key) ? [byKey.get(key)!] : []))
  return [...groups, ...unknownGroup]
}

/** One line for Save & export's *What goes in*: how the report's maps draw the existing openings. */
export function openingsOptionsSummary(options: OpeningsMapOptions, context: OpeningsContext): string {
  const colouring = OPENINGS_COLOURINGS.find((entry) => entry.id === options.colouring)?.label ?? options.colouring
  const breaks = options.colouring === 'breaks' ? ` (${options.breaks.join(', ')} years)` : ''
  const cutoff = cutoffWords(options.cutoff, context)
  const maps = OPENINGS_MAPS.filter((map) => options.maps.includes(map.id)).map((map) => map.label.toLowerCase())
  return [
    `${colouring}${breaks}`,
    cutoff ? `only openings ${cutoff}` : 'all openings',
    options.unknownYear === 'hide' ? 'openings with no harvest year left out' : null,
    maps.length ? `on the ${maps.join(', ')}` : 'on no map',
  ]
    .filter(Boolean)
    .join('; ')
}
