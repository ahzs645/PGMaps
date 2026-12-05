/**
 * How the road plan draws its designed roads (`docs/forestry-road-design/plan-display.md`): display
 * classes the roads belong to, and named configurations giving each road component its look in the
 * selected and non-selected state, the plan's shading and its labels. A configuration is drawing
 * only: it never changes a road, a section, a quantity, a cost or a warning, and a class never says
 * what a road is (`standards`, `mappedRoad` and stream classes stay where they are).
 *
 * A look is resolved in one order (`resolveComponent`): PGMaps' built-in look for the state, then the
 * configuration's, then the road's class's. A value left out inherits. A stored configuration keeps
 * only what the person set, so the built-in default draws the plan exactly as before.
 *
 * Pure: no DOM or network access. Parsed by hand (`parsePlanDisplay`), never trusted as stored.
 */
import { COLOR_RAMPS } from '@pgmaps/geo-toolkit/scales/colorRamps'
import { parseSymbolStyle, symbolStyleIsEmpty, type SymbolStyle } from '@/lib/mapSheet/symbolStyle'
import { CLEARING_LINE_COLOR } from './preparationFootprint'
import { PLAN_LINE_DASHES } from './planLegendModel'
import type { PlanLookKind } from './planDisplayLook'

/** The road components the plan can draw, in the order the editor lists them. Stored ids: never rename. */
export const PLAN_COMPONENTS = [
  'centreline',
  'road-edges',
  'formation',
  'slope-stakes',
  'cut',
  'fill',
  'clearing',
  'ditches',
  'shading',
  'station-ticks',
  'culverts',
] as const
export type PlanComponent = (typeof PLAN_COMPONENTS)[number]
export const isPlanComponent = (value: unknown): value is PlanComponent =>
  PLAN_COMPONENTS.includes(value as PlanComponent)

export type PlanDisplayState = 'selected' | 'nonSelected'
export const PLAN_DISPLAY_STATES: readonly PlanDisplayState[] = ['selected', 'nonSelected']
export const PLAN_DISPLAY_STATE_LABELS: Record<PlanDisplayState, string> = {
  selected: 'Selected road',
  nonSelected: 'Other roads',
}

export interface PlanComponentInfo {
  label: string
  shape: 'line' | 'area'
  /** What its look can draw (`drawnLook`): marks and ground widths on lines, patterns on areas. */
  look: PlanLookKind
  /** What the component is, and where its geometry comes from. */
  description: string
}
export const PLAN_COMPONENT_INFO: Record<PlanComponent, PlanComponentInfo> = {
  centreline: {
    label: 'Centreline',
    shape: 'line',
    look: 'line',
    description:
      'The road’s centreline. Over the grade limit and without terrain keep their red and grey on the selected road.',
  },
  'road-edges': {
    label: 'Road edges',
    shape: 'line',
    look: 'line',
    description: 'Formation edges from each station’s widths.',
  },
  formation: {
    label: 'Formation',
    shape: 'area',
    look: 'area',
    description: 'The formation surface between the road edges.',
  },
  'slope-stakes': {
    label: 'Slope stakes',
    shape: 'line',
    look: 'line',
    description: 'Catch lines: where each side’s batter meets the ground, from the sections’ daylight points.',
  },
  cut: { label: 'Cut', shape: 'area', look: 'area', description: 'Cut in the plan’s cut/fill shading.' },
  fill: { label: 'Fill', shape: 'area', look: 'area', description: 'Fill in the plan’s cut/fill shading.' },
  clearing: { label: 'Clearing limit', shape: 'line', look: 'line', description: 'Each side’s clearing limit.' },
  ditches: {
    label: 'Ditch bottoms',
    shape: 'line',
    look: 'line',
    description: 'Constructed ditch bottoms from the sections.',
  },
  shading: {
    label: 'Material, code pair and attribute shading',
    shape: 'area',
    look: 'plain',
    description: 'Whether the configuration’s other shading is drawn for these roads, and its opacity.',
  },
  'station-ticks': {
    label: 'Station ticks',
    shape: 'line',
    look: 'plain',
    description: 'Chainage ticks across the selected road.',
  },
  culverts: {
    label: 'Culverts',
    shape: 'line',
    look: 'plain',
    description: 'Culvert barrels and flow arrows. A culvert with warnings stays red.',
  },
}

/** A component's look: a shared `SymbolStyle` (points, dashes, opacity) and whether it is drawn. */
export type PlanComponentStyle = SymbolStyle & { visible?: boolean }
export type PlanStateStyles = Partial<Record<PlanComponent, PlanComponentStyle>>
export interface PlanStyleSet {
  selected?: PlanStateStyles
  nonSelected?: PlanStateStyles
}

/** A display class: a name and the roads in it, in the order the classes draw (first on top). */
export interface PlanDisplayClass {
  id: string
  name: string
  alignmentIds: string[]
}

/** A class's own looks in one configuration, whether its roads' labels are drawn, and their format. */
export interface PlanClassStyle extends PlanStyleSet {
  /** Off hides the station, curve and culvert labels of the class's roads. Absent is on. */
  labels?: boolean
  /** The class's own label format: each value set here replaces the configuration's. */
  labelFormat?: PlanLabelSettings
}

export type PlanLabelBackground = 'box' | 'halo' | 'none'
/**
 * A label format: the configuration's for the whole plan, and a class's own over it
 * (`PlanClassStyle.labelFormat`), each value left out inheriting.
 */
export interface PlanLabelSettings {
  stations?: boolean
  curves?: boolean
  culverts?: boolean
  /** Text size, points. */
  sizePt?: number
  /** Lower-case `#rrggbb`. */
  color?: string
  background?: PlanLabelBackground
}
export const PLAN_LABEL_SIZE_LIMITS = { min: 6, max: 16, step: 0.5 } as const
/**
 * The plan's labels as they were drawn before configurations: 8 px text on a pale box, stations and
 * curves named, culverts not (their names are in the card a click opens).
 */
export const DEFAULT_PLAN_LABELS: Required<Omit<PlanLabelSettings, 'color'>> & { color?: string } = {
  stations: true,
  curves: true,
  culverts: false,
  sizePt: 6,
  background: 'box',
}

/** Fields an attribute shading can read, each from the road analysis the plan already has. */
export const PLAN_ATTRIBUTES = ['grade', 'abs-grade', 'centre-cut-fill', 'ground-grade', 'radius'] as const
export type PlanAttribute = (typeof PLAN_ATTRIBUTES)[number]
export const PLAN_ATTRIBUTE_INFO: Record<PlanAttribute, { label: string; unit: string; description: string }> = {
  grade: {
    label: 'Grade (signed)',
    unit: '%',
    description: 'Design grade, positive rising up-station, from the road analysis.',
  },
  'abs-grade': { label: 'Grade (either way)', unit: '%', description: 'Design grade without its direction.' },
  'centre-cut-fill': {
    label: 'Centreline cut (+) / fill (−)',
    unit: 'm',
    description: 'Ground minus design level at the centreline.',
  },
  'ground-grade': { label: 'Ground grade', unit: '%', description: 'The ground’s grade along the centreline.' },
  radius: { label: 'Curve radius', unit: 'm', description: 'Horizontal curve radius; tangents have none.' },
}

/** One attribute class: `min` ≤ value < `max`, the last class also taking its `max`. */
export interface PlanInterval {
  min: number
  max: number
  color: string
}

export type PlanShadingMode = 'dominant' | 'cut-fill' | 'material' | 'code-pair' | 'attribute' | 'none'
export const PLAN_SHADING_MODES: readonly { value: PlanShadingMode; label: string; description: string }[] = [
  {
    value: 'dominant',
    label: 'Cut or fill by interval',
    description: 'Each station interval’s footprint in one colour, by whether its cut or fill area is larger.',
  },
  {
    value: 'cut-fill',
    label: 'Cut and fill zones',
    description:
      'Cut and fill as they lie across each section, split where the ground crosses the design: a sidehill shows cut uphill and fill downhill.',
  },
  {
    value: 'material',
    label: 'Material layers',
    description: 'Each surfacing course over its footprint, from the template’s layers at each station.',
  },
  { value: 'code-pair', label: 'Code pairs', description: 'A fill between two named section codes.' },
  {
    value: 'attribute',
    label: 'Attribute ranges',
    description: 'A field of the road analysis in coloured ranges, as a band along the road or over its footprint.',
  },
  { value: 'none', label: 'None', description: 'No shading.' },
]

export interface PlanCodePair {
  from: string
  to: string
  style?: SymbolStyle
}
export interface PlanMaterialStyle {
  /** The layer's id (`SectionLayer.id`, or `surfacing` for a template without layers). */
  layer: string
  style?: SymbolStyle
  /** Off leaves the layer out. Absent is on. */
  visible?: boolean
}
export interface PlanShading {
  mode: PlanShadingMode
  /** Cut/fill zones: which ground is compared with the design. Absent is the original ground. */
  basis?: 'ground' | 'prepared'
  /** Material layers' looks; a layer not listed is drawn in its default look. */
  materials?: PlanMaterialStyle[]
  pairs?: PlanCodePair[]
  attribute?: PlanAttribute
  intervals?: PlanInterval[]
  /** Attribute display: a band of a paper width along the centreline, or the footprint between stations. */
  display?: 'band' | 'zones'
  /** The band's width on paper, millimetres. Display only: never a road width. */
  bandWidthMm?: number
  /** The colour of a value the analysis does not have. */
  unknownColor?: string
}
export const PLAN_BAND_WIDTH_LIMITS = { min: 0.5, max: 15, step: 0.5 } as const
export const DEFAULT_BAND_WIDTH_MM = 5
export const UNKNOWN_SHADING_COLOR = '#9ca3af'

/** A named display configuration. Everything is optional: left out, PGMaps' own look is drawn. */
export interface PlanDisplayConfiguration {
  id: string
  name: string
  styles?: PlanStyleSet
  /** Each class's own looks, by class id. */
  classStyles?: Record<string, PlanClassStyle>
  /** Template code lines drawn along the road (`sectionCodePoints` codes), each with its look. */
  codeLines?: { code: string; style?: SymbolStyle }[]
  labels?: PlanLabelSettings
  shading?: PlanShading
}

/** The project's plan display: its classes, configurations and the one the plan draws. */
export interface PlanDisplaySettings {
  classes?: PlanDisplayClass[]
  configurations?: PlanDisplayConfiguration[]
  /** The configuration the live plan draws. Absent (or gone) draws PGMaps' own look. */
  activeId?: string
}

export const PLAN_DISPLAY_LIMITS = {
  classes: 50,
  configurations: 20,
  codeLines: 30,
  pairs: 12,
  materials: 30,
  intervals: 24,
  name: 80,
} as const

/** The configuration PGMaps draws when none is chosen. Never stored. */
export const BUILT_IN_CONFIGURATION_ID = 'pgmaps-default'
export const BUILT_IN_CONFIGURATION: PlanDisplayConfiguration = {
  id: BUILT_IN_CONFIGURATION_ID,
  name: 'PGMaps default',
}

const PT = 72 / 96
/**
 * The built-in looks. Widths are the plan's old pixel widths in points (`PX_PER_PT`), so a
 * configuration that sets nothing draws exactly as the plan did. Other roads show only their
 * centreline, in their own colour (colour absent: the road's own).
 */
export const BUILT_IN_STYLES: Record<PlanDisplayState, Record<PlanComponent, PlanComponentStyle>> = {
  selected: {
    centreline: { visible: true, color: '#d97706', width: 4 * PT, dash: 'solid' },
    'road-edges': { visible: true, color: '#78716c', width: 1.2 * PT, dash: 'solid' },
    formation: { visible: true, color: '#fef3c7', opacity: 0.55, width: 0.75, dash: 'solid' },
    'slope-stakes': { visible: false, color: '#a16207', width: 1.2 * PT, dash: 'dashed' },
    cut: { visible: true, color: '#d97706', opacity: 0.28, width: 0.75, dash: 'solid' },
    fill: { visible: true, color: '#3b82f6', opacity: 0.28, width: 0.75, dash: 'solid' },
    clearing: { visible: true, color: CLEARING_LINE_COLOR, width: 1.4 * PT, dash: 'custom', dashPattern: [4, 2] },
    ditches: {
      visible: true,
      color: '#0f766e',
      width: 2 * PT,
      dash: 'custom',
      dashPattern: [...PLAN_LINE_DASHES.ditch],
    },
    shading: { visible: true, color: '#7c3aed', opacity: 0.45, width: 0.75, dash: 'solid' },
    'station-ticks': { visible: true, color: '#1c1917', width: 1 * PT, dash: 'solid' },
    culverts: { visible: true, color: '#0284c7', width: 1.75 * PT, dash: 'solid' },
  },
  nonSelected: {
    centreline: { visible: true, width: 2.5 * PT, dash: 'solid' },
    'road-edges': { visible: false, color: '#78716c', width: 1.2 * PT, dash: 'solid' },
    formation: { visible: false, color: '#fef3c7', opacity: 0.45, width: 0.75, dash: 'solid' },
    'slope-stakes': { visible: false, color: '#a16207', width: 1.2 * PT, dash: 'dashed' },
    cut: { visible: false, color: '#d97706', opacity: 0.2, width: 0.75, dash: 'solid' },
    fill: { visible: false, color: '#3b82f6', opacity: 0.2, width: 0.75, dash: 'solid' },
    clearing: { visible: false, color: CLEARING_LINE_COLOR, width: 1.4 * PT, dash: 'custom', dashPattern: [4, 2] },
    ditches: {
      visible: false,
      color: '#0f766e',
      width: 2 * PT,
      dash: 'custom',
      dashPattern: [...PLAN_LINE_DASHES.ditch],
    },
    shading: { visible: false, color: '#7c3aed', opacity: 0.35, width: 0.75, dash: 'solid' },
    'station-ticks': { visible: false, color: '#1c1917', width: 1 * PT, dash: 'solid' },
    culverts: { visible: false, color: '#0284c7', width: 1.75 * PT, dash: 'solid' },
  },
}

// ---- Reading the settings ---------------------------------------------------------------------

/** The configuration the plan draws: the chosen one, else PGMaps' own. */
export function activeConfiguration(settings: PlanDisplaySettings | undefined): PlanDisplayConfiguration {
  return configurationById(settings, settings?.activeId)
}

/** A configuration by id; an id the project does not hold reads as PGMaps' own. */
export function configurationById(
  settings: PlanDisplaySettings | undefined,
  id: string | undefined,
): PlanDisplayConfiguration {
  return (id && settings?.configurations?.find((c) => c.id === id)) || BUILT_IN_CONFIGURATION
}

/** The class a road is in, or undefined. */
export function classOf(settings: PlanDisplaySettings | undefined, alignmentId: string): PlanDisplayClass | undefined {
  return settings?.classes?.find((c) => c.alignmentIds.includes(alignmentId))
}

/** Where a road's class draws among the classes: 0 first (on top); a road with no class draws last. */
export function classRank(settings: PlanDisplaySettings | undefined, alignmentId: string): number {
  const classes = settings?.classes ?? []
  const index = classes.findIndex((c) => c.alignmentIds.includes(alignmentId))
  return index < 0 ? classes.length : index
}

/** Where a resolved value came from, for the editor's "inherited" marks. */
export type PlanStyleSource = 'built-in' | 'configuration' | 'class'
export interface ResolvedComponent {
  visible: boolean
  style: PlanComponentStyle
  /** The level that set each value, for the editor. */
  sources: Partial<Record<keyof PlanComponentStyle, PlanStyleSource>>
}

const merge = (
  base: PlanComponentStyle,
  sources: ResolvedComponent['sources'],
  over: PlanComponentStyle | undefined,
  source: PlanStyleSource,
): PlanComponentStyle => {
  if (!over) return base
  const next: PlanComponentStyle = { ...base }
  for (const [key, value] of Object.entries(over) as [keyof PlanComponentStyle, unknown][]) {
    if (value === undefined) continue
    ;(next as Record<string, unknown>)[key] = value
    sources[key] = source
  }
  // A preset dash set over a custom one drops the custom lengths with it.
  if (over.dash !== undefined && over.dash !== 'custom') delete next.dashPattern
  return next
}

/** One component's look for a road: built-in, then configuration, then the road's class. */
export function resolveComponent(
  configuration: PlanDisplayConfiguration,
  classId: string | undefined,
  component: PlanComponent,
  state: PlanDisplayState,
): ResolvedComponent {
  const sources: ResolvedComponent['sources'] = {}
  const builtIn = BUILT_IN_STYLES[state][component]
  for (const key of Object.keys(builtIn) as (keyof PlanComponentStyle)[]) sources[key] = 'built-in'
  let style = merge(builtIn, sources, undefined, 'built-in')
  style = merge(style, sources, configuration.styles?.[state]?.[component], 'configuration')
  if (classId) style = merge(style, sources, configuration.classStyles?.[classId]?.[state]?.[component], 'class')
  return { visible: style.visible !== false, style, sources }
}

/** Every component's look for one road in one state. */
export function resolveRoadStyles(
  configuration: PlanDisplayConfiguration,
  classId: string | undefined,
  state: PlanDisplayState,
): Record<PlanComponent, ResolvedComponent> {
  return Object.fromEntries(
    PLAN_COMPONENTS.map((component) => [component, resolveComponent(configuration, classId, component, state)]),
  ) as Record<PlanComponent, ResolvedComponent>
}

/**
 * The label values set for a road's labels: the configuration's, then its class's own over them.
 * Only what someone set, so labels with nothing set keep their own look.
 */
export function labelSettings(configuration: PlanDisplayConfiguration, classId?: string): PlanLabelSettings {
  return {
    ...stripUndefined(configuration.labels ?? {}),
    ...(classId ? stripUndefined(configuration.classStyles?.[classId]?.labelFormat ?? {}) : {}),
  }
}

/** A road's label format, with each value left out read from `DEFAULT_PLAN_LABELS`. */
export function resolveLabels(configuration: PlanDisplayConfiguration, classId?: string) {
  return { ...DEFAULT_PLAN_LABELS, ...labelSettings(configuration, classId) }
}

/**
 * The configuration with a label format set at a scope (`null`: the configuration's own, else a
 * class's). A value equal to what the scope inherits is not kept, so it follows a later change.
 */
export function withLabelFormat(
  configuration: PlanDisplayConfiguration,
  classId: string | null,
  format: PlanLabelSettings,
): PlanDisplayConfiguration {
  const inherited: PlanLabelSettings = classId
    ? resolveLabels({ ...configuration, classStyles: undefined })
    : DEFAULT_PLAN_LABELS
  const next = stripUndefined(format) as PlanLabelSettings
  for (const key of Object.keys(next) as (keyof PlanLabelSettings)[]) if (next[key] === inherited[key]) delete next[key]
  if (classId === null) {
    const rest = { ...configuration }
    delete rest.labels
    return Object.keys(next).length ? { ...rest, labels: next } : rest
  }
  const current = { ...(configuration.classStyles?.[classId] ?? {}) }
  delete current.labelFormat
  return withClassStyle(configuration, classId, Object.keys(next).length ? { ...current, labelFormat: next } : current)
}

/** Whether a road's labels are drawn: its class can switch them off. */
export function classLabelsShown(configuration: PlanDisplayConfiguration, classId: string | undefined): boolean {
  return !classId || configuration.classStyles?.[classId]?.labels !== false
}

/** The field attribute shading reads when none is chosen: the field the dialog shows first. */
export const DEFAULT_PLAN_ATTRIBUTE: PlanAttribute = 'grade'

/** The configuration's shading, `dominant` (the plan as it was) when it sets none. */
export function resolveShading(configuration: PlanDisplayConfiguration): PlanShading {
  const shading = configuration.shading ?? { mode: 'dominant' }
  return shading.mode === 'attribute' && !shading.attribute
    ? { ...shading, attribute: DEFAULT_PLAN_ATTRIBUTE }
    : shading
}

const stripUndefined = <T extends object>(value: T): Partial<T> =>
  Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>

// ---- Attribute ranges -------------------------------------------------------------------------

/** The interval a value falls in: `min` ≤ v < `max`, the top interval taking its own `max`. */
export function intervalIndex(intervals: readonly PlanInterval[], value: number | null | undefined): number {
  if (value === null || value === undefined || !Number.isFinite(value)) return -1
  const last = intervals.length - 1
  for (let i = 0; i < intervals.length; i++) {
    const { min, max } = intervals[i]
    if (value >= min && (value < max || (i === last && value <= max))) return i
  }
  return -1
}

const hex = (value: string): [number, number, number] => [
  parseInt(value.slice(1, 3), 16),
  parseInt(value.slice(3, 5), 16),
  parseInt(value.slice(5, 7), 16),
]
const toHex = (rgb: readonly number[]) =>
  `#${rgb
    .map((v) =>
      Math.round(Math.max(0, Math.min(255, v)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`

/** A colour `t` (0–1) of the way along a list of anchors, linear in RGB between them. */
export function rampColor(anchors: readonly string[], t: number): string {
  if (!anchors.length) return UNKNOWN_SHADING_COLOR
  if (anchors.length === 1) return anchors[0]
  const at = Math.max(0, Math.min(1, t)) * (anchors.length - 1)
  const i = Math.min(anchors.length - 2, Math.floor(at))
  const a = hex(anchors[i]),
    b = hex(anchors[i + 1]),
    f = at - i
  return toHex(a.map((v, k) => v + (b[k] - v) * f))
}

/** A ramp's anchors: a `COLOR_RAMPS` id, or two colours from one to the other. */
export function rampAnchors(ramp: string | readonly [string, string], reverse = false): string[] {
  const anchors =
    typeof ramp === 'string'
      ? [...(COLOR_RAMPS.find((r) => r.id === ramp)?.colors ?? ['#ffff00', '#000000'])]
      : [...ramp]
  return reverse ? anchors.reverse() : anchors
}

/**
 * `count` equal intervals from `min` to `max`, coloured evenly along the ramp, as RoadEng's *Generate*
 * makes them (ten from −6 to 9 are 1.5 wide). The ends are kept exactly; inner breaks are rounded to
 * 1e-9 so they read back as typed.
 */
export function generateIntervals(min: number, max: number, count: number, anchors: readonly string[]): PlanInterval[] {
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min)
    throw Error('The range needs a top above its bottom.')
  const n = Math.round(count)
  if (n < 1 || n > PLAN_DISPLAY_LIMITS.intervals) throw Error(`Use 1 to ${PLAN_DISPLAY_LIMITS.intervals} intervals.`)
  const step = (max - min) / n
  const at = (i: number) => (i === 0 ? min : i === n ? max : Math.round((min + step * i) * 1e9) / 1e9)
  return Array.from({ length: n }, (_, i) => ({
    min: at(i),
    max: at(i + 1),
    color: rampColor(anchors, n === 1 ? 0 : i / (n - 1)),
  }))
}

// ---- Editing ----------------------------------------------------------------------------------

/** A configuration's style set at a scope: the configuration's own, or one class's. */
function scopeStyles(configuration: PlanDisplayConfiguration, classId: string | null): PlanStyleSet | undefined {
  return classId === null ? configuration.styles : configuration.classStyles?.[classId]
}

/**
 * The configuration with one component's look set at a scope (`null`: the configuration's own,
 * else a class's) and state. An empty look removes the entry, so it inherits again.
 */
export function withComponentStyle(
  configuration: PlanDisplayConfiguration,
  classId: string | null,
  state: PlanDisplayState,
  component: PlanComponent,
  style: PlanComponentStyle | undefined,
): PlanDisplayConfiguration {
  const current = scopeStyles(configuration, classId) ?? {}
  const stateStyles: PlanStateStyles = { ...(current[state] ?? {}) }
  const clean = style ? stripUndefined(style) : undefined
  if (!clean || (symbolStyleIsEmpty(clean) && clean.visible === undefined)) delete stateStyles[component]
  else stateStyles[component] = clean
  const nextSet: PlanStyleSet = { ...current, [state]: stateStyles }
  if (!Object.keys(stateStyles).length) delete nextSet[state]
  if (classId === null) {
    const rest = { ...configuration }
    delete rest.styles
    return Object.keys(nextSet).length ? { ...rest, styles: nextSet } : rest
  }
  return withClassStyle(configuration, classId, nextSet)
}

/** The configuration with one class's own looks and label switch replaced. */
export function withClassStyle(
  configuration: PlanDisplayConfiguration,
  classId: string,
  value: PlanClassStyle | undefined,
): PlanDisplayConfiguration {
  const classStyles = { ...(configuration.classStyles ?? {}) }
  const clean = value ? stripUndefined(value) : undefined
  if (!clean || !Object.keys(clean).length) delete classStyles[classId]
  else classStyles[classId] = clean as PlanClassStyle
  const rest = { ...configuration }
  delete rest.classStyles
  return Object.keys(classStyles).length ? { ...rest, classStyles } : rest
}

/** The settings with one configuration replaced (or added at the end). */
export function withConfiguration(
  settings: PlanDisplaySettings | undefined,
  configuration: PlanDisplayConfiguration,
): PlanDisplaySettings {
  const list = settings?.configurations ?? []
  const exists = list.some((c) => c.id === configuration.id)
  return {
    ...(settings ?? {}),
    configurations: exists
      ? list.map((c) => (c.id === configuration.id ? configuration : c))
      : [...list, configuration],
  }
}

/** The settings without a configuration; the plan falls back to PGMaps' own when it was active. */
export function withoutConfiguration(settings: PlanDisplaySettings | undefined, id: string): PlanDisplaySettings {
  const configurations = (settings?.configurations ?? []).filter((c) => c.id !== id)
  const { activeId, ...rest } = settings ?? {}
  return { ...rest, configurations, ...(activeId && activeId !== id ? { activeId } : {}) }
}

/** A name not yet used by another configuration: `name`, else `name (2)`, `name (3)`… */
export function uniqueName(names: readonly string[], name: string): string {
  const taken = new Set(names.map((n) => n.trim().toLowerCase()))
  const base = name.trim().slice(0, PLAN_DISPLAY_LIMITS.name - 5) || 'Configuration'
  if (!taken.has(base.toLowerCase())) return base
  for (let i = 2; ; i++) if (!taken.has(`${base} (${i})`.toLowerCase())) return `${base} (${i})`
}

/** The roads moved into a class (`null`: out of every class). A road is in one class at most. */
export function assignToClass(
  settings: PlanDisplaySettings | undefined,
  alignmentIds: readonly string[],
  classId: string | null,
): PlanDisplaySettings {
  const moving = new Set(alignmentIds)
  const classes = (settings?.classes ?? []).map((c) => {
    const kept = c.alignmentIds.filter((id) => !moving.has(id))
    return { ...c, alignmentIds: c.id === classId ? [...new Set([...kept, ...alignmentIds])] : kept }
  })
  return { ...(settings ?? {}), classes }
}

/** A class moved one place up (−1) or down (+1) in the draw order. */
export function moveClass(settings: PlanDisplaySettings | undefined, classId: string, by: -1 | 1): PlanDisplaySettings {
  const classes = [...(settings?.classes ?? [])]
  const from = classes.findIndex((c) => c.id === classId)
  const to = from + by
  if (from < 0 || to < 0 || to >= classes.length) return settings ?? {}
  ;[classes[from], classes[to]] = [classes[to], classes[from]]
  return { ...(settings ?? {}), classes }
}

/** The settings without a class: its roads leave it, and every configuration forgets its looks. */
export function withoutClass(settings: PlanDisplaySettings | undefined, classId: string): PlanDisplaySettings {
  return {
    ...(settings ?? {}),
    classes: (settings?.classes ?? []).filter((c) => c.id !== classId),
    configurations: (settings?.configurations ?? []).map((c) => withClassStyle(c, classId, undefined)),
  }
}

/** Whether the settings hold nothing, so a project without them writes nothing. */
export const planDisplayIsEmpty = (settings: PlanDisplaySettings | undefined) =>
  !settings || (!settings.classes?.length && !settings.configurations?.length && !settings.activeId)

// ---- Parsing ----------------------------------------------------------------------------------

const record = (value: unknown, label: string): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error(`${label} must be an object.`)
  return value as Record<string, unknown>
}
const list = (value: unknown, label: string, max: number): unknown[] => {
  if (!Array.isArray(value)) throw Error(`${label} must be a list.`)
  if (value.length > max) throw Error(`${label}: at most ${max}.`)
  return value
}
const idText = (value: unknown, label: string) => {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_.:-]{1,100}$/.test(value)) throw Error(`${label} is not a valid id.`)
  return value
}
const nameText = (value: unknown, label: string) => {
  if (typeof value !== 'string' || !value.trim() || value.length > PLAN_DISPLAY_LIMITS.name)
    throw Error(`${label} needs a name of up to ${PLAN_DISPLAY_LIMITS.name} characters.`)
  return value.trim()
}
const color = (value: unknown, label: string) => {
  if (typeof value !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(value)) throw Error(`${label} must be a #rrggbb colour.`)
  return value.toLowerCase()
}
const finiteNumber = (value: unknown, label: string, min = -1e9, max = 1e9) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max)
    throw Error(`${label} must be a number from ${min} to ${max}.`)
  return value
}
const bool = (value: unknown, label: string) => {
  if (typeof value !== 'boolean') throw Error(`${label} must be true or false.`)
  return value
}
const codeText = (value: unknown, label: string) => {
  if (typeof value !== 'string' || !/^[\w.:+-]{1,80}$/.test(value)) throw Error(`${label} is not a section code.`)
  return value
}

function parseComponentStyle(value: unknown, label: string): PlanComponentStyle {
  const r = record(value, label)
  const { visible, ...look } = r
  return {
    ...parseSymbolStyle(look, label),
    ...(visible === undefined ? {} : { visible: bool(visible, `${label} shown`) }),
  }
}
function parseStateStyles(value: unknown, label: string): PlanStateStyles {
  const r = record(value, label)
  const out: PlanStateStyles = {}
  for (const [key, style] of Object.entries(r)) {
    if (!isPlanComponent(key)) throw Error(`${label}: unknown road component "${key}".`)
    const parsed = parseComponentStyle(style, `${label} ${PLAN_COMPONENT_INFO[key].label}`)
    if (!symbolStyleIsEmpty(parsed) || parsed.visible !== undefined) out[key] = parsed
  }
  return out
}
function parseStyleSet(value: unknown, label: string): PlanStyleSet {
  const r = record(value, label)
  const out: PlanStyleSet = {}
  for (const state of PLAN_DISPLAY_STATES)
    if (r[state] !== undefined) {
      const styles = parseStateStyles(r[state], `${label} ${PLAN_DISPLAY_STATE_LABELS[state].toLowerCase()}`)
      if (Object.keys(styles).length) out[state] = styles
    }
  return out
}
function parseLabels(value: unknown): PlanLabelSettings {
  const r = record(value, 'Plan labels')
  const background = r.background
  if (background !== undefined && !['box', 'halo', 'none'].includes(background as string))
    throw Error('Plan label background must be box, halo or none.')
  return stripUndefined({
    stations: r.stations === undefined ? undefined : bool(r.stations, 'Station labels'),
    curves: r.curves === undefined ? undefined : bool(r.curves, 'Curve labels'),
    culverts: r.culverts === undefined ? undefined : bool(r.culverts, 'Culvert labels'),
    sizePt:
      r.sizePt === undefined
        ? undefined
        : finiteNumber(r.sizePt, 'Label size', PLAN_LABEL_SIZE_LIMITS.min, PLAN_LABEL_SIZE_LIMITS.max),
    color: r.color === undefined ? undefined : color(r.color, 'Label colour'),
    background: background as PlanLabelBackground | undefined,
  })
}
function parseShading(value: unknown): PlanShading {
  const r = record(value, 'Plan shading')
  const mode = r.mode
  if (!PLAN_SHADING_MODES.some((m) => m.value === mode)) throw Error('Unknown plan shading.')
  const intervals =
    r.intervals === undefined
      ? undefined
      : list(r.intervals, 'Attribute intervals', PLAN_DISPLAY_LIMITS.intervals).map((entry, i) => {
          const e = record(entry, 'Attribute interval')
          const min = finiteNumber(e.min, `Interval ${i + 1} from`),
            max = finiteNumber(e.max, `Interval ${i + 1} to`)
          if (max <= min) throw Error(`Interval ${i + 1} must end above where it starts.`)
          return { min, max, color: color(e.color, `Interval ${i + 1} colour`) }
        })
  if (intervals?.some((v, i) => i > 0 && v.min < intervals[i - 1].max - 1e-9))
    throw Error('Attribute intervals must run upward without overlapping.')
  if (r.attribute !== undefined && !PLAN_ATTRIBUTES.includes(r.attribute as PlanAttribute))
    throw Error('Unknown shading attribute.')
  if (r.display !== undefined && r.display !== 'band' && r.display !== 'zones')
    throw Error('Attribute display must be a band or zones.')
  if (r.basis !== undefined && r.basis !== 'ground' && r.basis !== 'prepared')
    throw Error('Cut/fill basis must be the original or prepared ground.')
  return stripUndefined({
    mode: mode as PlanShadingMode,
    basis: r.basis as PlanShading['basis'],
    materials:
      r.materials === undefined
        ? undefined
        : list(r.materials, 'Material looks', PLAN_DISPLAY_LIMITS.materials).map((entry) => {
            const e = record(entry, 'Material look')
            const style = e.style === undefined ? undefined : parseSymbolStyle(e.style, 'Material look')
            return stripUndefined({
              layer: codeText(e.layer, 'Material layer'),
              style: style && !symbolStyleIsEmpty(style) ? style : undefined,
              visible: e.visible === undefined ? undefined : bool(e.visible, 'Material shown'),
            }) as PlanMaterialStyle
          }),
    pairs:
      r.pairs === undefined
        ? undefined
        : list(r.pairs, 'Code pairs', PLAN_DISPLAY_LIMITS.pairs).map((entry) => {
            const e = record(entry, 'Code pair')
            const style = e.style === undefined ? undefined : parseSymbolStyle(e.style, 'Code pair look')
            const from = codeText(e.from, 'Code pair start'),
              to = codeText(e.to, 'Code pair end')
            if (from === to) throw Error('A code pair needs two different codes.')
            return { from, to, ...(style && !symbolStyleIsEmpty(style) ? { style } : {}) }
          }),
    attribute: r.attribute as PlanAttribute | undefined,
    intervals,
    display: r.display as PlanShading['display'],
    bandWidthMm:
      r.bandWidthMm === undefined
        ? undefined
        : finiteNumber(r.bandWidthMm, 'Band width', PLAN_BAND_WIDTH_LIMITS.min, PLAN_BAND_WIDTH_LIMITS.max),
    unknownColor: r.unknownColor === undefined ? undefined : color(r.unknownColor, 'Unknown value colour'),
  }) as PlanShading
}

function parseConfiguration(value: unknown, classIds: ReadonlySet<string>): PlanDisplayConfiguration {
  const r = record(value, 'Plan display configuration')
  const name = nameText(r.name, 'A plan display configuration')
  const id = idText(r.id, `Configuration ${name}`)
  if (id === BUILT_IN_CONFIGURATION_ID) throw Error('That configuration id is PGMaps’ own.')
  const styles = r.styles === undefined ? undefined : parseStyleSet(r.styles, name)
  const classStyles: Record<string, PlanClassStyle> = {}
  if (r.classStyles !== undefined)
    for (const [classId, entry] of Object.entries(record(r.classStyles, `${name} class looks`))) {
      // A class that is gone leaves no look behind.
      if (!classIds.has(classId)) continue
      const e = record(entry, `${name} class look`)
      const set = parseStyleSet({ selected: e.selected, nonSelected: e.nonSelected }, `${name} class look`)
      const labelFormat = e.labelFormat === undefined ? undefined : parseLabels(e.labelFormat)
      const style: PlanClassStyle = {
        ...set,
        ...(e.labels === undefined ? {} : { labels: bool(e.labels, 'Class labels') }),
        ...(labelFormat && Object.keys(labelFormat).length ? { labelFormat } : {}),
      }
      if (Object.keys(style).length) classStyles[classId] = style
    }
  const codeLines =
    r.codeLines === undefined
      ? undefined
      : list(r.codeLines, 'Code lines', PLAN_DISPLAY_LIMITS.codeLines).map((entry) => {
          const e = record(entry, 'Code line')
          const style = e.style === undefined ? undefined : parseSymbolStyle(e.style, 'Code line look')
          return { code: codeText(e.code, 'Code line'), ...(style && !symbolStyleIsEmpty(style) ? { style } : {}) }
        })
  if (codeLines && new Set(codeLines.map((c) => c.code)).size !== codeLines.length)
    throw Error('List each code line once.')
  const labels = r.labels === undefined ? undefined : parseLabels(r.labels)
  return {
    id,
    name,
    ...(styles && Object.keys(styles).length ? { styles } : {}),
    ...(Object.keys(classStyles).length ? { classStyles } : {}),
    ...(codeLines?.length ? { codeLines } : {}),
    ...(labels && Object.keys(labels).length ? { labels } : {}),
    ...(r.shading === undefined ? {} : { shading: parseShading(r.shading) }),
  }
}

/**
 * The plan display read from a project file. A class keeps only roads the project has (a road in two
 * classes stays in the first), a configuration drops the looks of classes that are gone, and an
 * active id the project does not hold is dropped. Anything else that does not read is an error.
 */
export function parsePlanDisplay(value: unknown, alignmentIds: readonly string[]): PlanDisplaySettings {
  const r = record(value, 'Plan display')
  const roads = new Set(alignmentIds)
  const seen = new Set<string>()
  const classes =
    r.classes === undefined
      ? []
      : list(r.classes, 'Display classes', PLAN_DISPLAY_LIMITS.classes).map((entry) => {
          const e = record(entry, 'Display class')
          const name = nameText(e.name, 'A display class')
          const members = list(e.alignmentIds, `${name} roads`, 10_000).filter(
            (id): id is string => typeof id === 'string' && roads.has(id) && !seen.has(id),
          )
          for (const id of members) seen.add(id)
          return { id: idText(e.id, `Class ${name}`), name, alignmentIds: [...new Set(members)] }
        })
  if (new Set(classes.map((c) => c.id)).size !== classes.length) throw Error('Display class ids must be unique.')
  const classIds = new Set(classes.map((c) => c.id))
  const configurations =
    r.configurations === undefined
      ? []
      : list(r.configurations, 'Plan display configurations', PLAN_DISPLAY_LIMITS.configurations).map((entry) =>
          parseConfiguration(entry, classIds),
        )
  if (new Set(configurations.map((c) => c.id)).size !== configurations.length)
    throw Error('Plan display configuration ids must be unique.')
  const activeId =
    typeof r.activeId === 'string' && configurations.some((c) => c.id === r.activeId) ? r.activeId : undefined
  return {
    ...(classes.length ? { classes } : {}),
    ...(configurations.length ? { configurations } : {}),
    ...(activeId ? { activeId } : {}),
  }
}
