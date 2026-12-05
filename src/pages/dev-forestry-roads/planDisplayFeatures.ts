/**
 * The plan's road components as geometry, for any road with an analysis (`docs/forestry-road-design/
 * plan-display.md`): edges, formation, slope stakes, the cut/fill footprint, clearing, ditches, code
 * lines and the configuration's shading. Every position comes from the road's calculated stations
 * (`RoadStation`, `sectionCodePoints`), never from a screen offset, and a station where a value is
 * missing breaks the line or leaves the strip out rather than joining across it.
 *
 * Geometry is built once per analysis (`roadDisplayGeometry`, cached by the analysis object) and
 * styled afterwards (`styledRoadFeatures`), so changing a colour never rebuilds a section.
 *
 * Pure: no DOM or network access.
 */
import { isBeyondReachFlag, offsetCoordinate } from './engine'
import { clearingLineFeatures, preparationMarginFeatures } from './preparationFootprint'
import { sectionCodePoints, type SectionCodePoint } from './sectionGeometry'
import { courseStack } from './sectionStructures'
import {
  intervalIndex,
  PLAN_ATTRIBUTE_INFO,
  PLAN_COMPONENT_INFO,
  UNKNOWN_SHADING_COLOR,
  DEFAULT_BAND_WIDTH_MM,
  type PlanAttribute,
  type PlanComponent,
  type PlanComponentStyle,
  type PlanDisplayConfiguration,
  type PlanInterval,
  type PlanShading,
  type ResolvedComponent,
} from './planDisplay'
import { lookProperties } from './planDisplayLook'
import type { Coordinate, RoadAnalysis, RoadStation, RoadTemplate, SectionLayer } from './types'

type Feature = GeoJSON.Feature<GeoJSON.Geometry, Record<string, unknown>>
const EPS = 1e-6

/** A point `offset` metres across the road at a station; negative is left looking up-station. */
export const across = (s: RoadStation, offset: number): Coordinate =>
  offset === 0 ? s.coordinate : offsetCoordinate(s.coordinate, s.bearing + 90, offset)

const lineFeature = (coordinates: Coordinate[], properties: Record<string, unknown>): Feature => ({
  type: 'Feature',
  geometry: { type: 'LineString', coordinates },
  properties,
})
const polygonFeature = (ring: Coordinate[], properties: Record<string, unknown>): Feature => ({
  type: 'Feature',
  geometry: { type: 'Polygon', coordinates: [[...ring, ring[0]]] },
  properties,
})
/** A quad between two stations from an inner to an outer offset at each. */
const strip = (a: RoadStation, b: RoadStation, aIn: number, aOut: number, bIn: number, bOut: number) => [
  across(a, aIn),
  across(b, bIn),
  across(b, bOut),
  across(a, aOut),
]

/** Runs of consecutive non-null values into lines of two or more points. */
function runs(points: (Coordinate | null)[]): Coordinate[][] {
  const out: Coordinate[][] = []
  let run: Coordinate[] = []
  for (const p of points) {
    if (p) run.push(p)
    else {
      if (run.length > 1) out.push(run)
      run = []
    }
  }
  if (run.length > 1) out.push(run)
  return out
}

const finite = (v: number | null | undefined): v is number => v !== null && v !== undefined && Number.isFinite(v)

/** Every station's named section points, with the template it was built to. */
export function stationCodePoints(analysis: RoadAnalysis, fallback: RoadTemplate): SectionCodePoint[][] {
  const templates = new Map(analysis.engineering?.stations.map((s) => [s.chainage, s.template]))
  return analysis.stations.map((s) => sectionCodePoints(s, templates.get(s.chainage) ?? fallback))
}

/** The codes the road's sections hold anywhere, in the order a section lists them left to right. */
export function availableCodes(points: readonly SectionCodePoint[][]): string[] {
  const order = new Map<string, number>()
  for (const station of points)
    for (const p of station) if (!order.has(p.code) || p.offset < order.get(p.code)!) order.set(p.code, p.offset)
  return [...order].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).map(([code]) => code)
}

// ---- Components ------------------------------------------------------------------------------

const designed = (s: RoadStation) => s.groundElevation !== null && s.designElevation !== null

export function formationPolygons(stations: readonly RoadStation[]): Feature[] {
  return stations.slice(1).flatMap((b, i) => {
    const a = stations[i]
    if (!designed(a) || !designed(b)) return []
    return [
      polygonFeature(strip(a, b, -a.leftWidth, a.rightWidth, -b.leftWidth, b.rightWidth), {
        chainage: (a.chainage + b.chainage) / 2,
      }),
    ]
  })
}

export function edgeLines(stations: readonly RoadStation[]): Feature[] {
  return stations.slice(1).flatMap((b, i) => {
    const a = stations[i]
    if (!designed(a) || !designed(b)) return []
    return ([-1, 1] as const).map((side) =>
      lineFeature(
        [
          across(a, side * (side < 0 ? a.leftWidth : a.rightWidth)),
          across(b, side * (side < 0 ? b.leftWidth : b.rightWidth)),
        ],
        { chainage: (a.chainage + b.chainage) / 2, side: side < 0 ? 'left' : 'right' },
      ),
    )
  })
}

/** Catch lines: each side's daylight point through the stations, broken where it is missing. */
export function slopeStakeLines(stations: readonly RoadStation[]): Feature[] {
  return ([-1, 1] as const).flatMap((side) =>
    runs(
      stations.map((s) => {
        const daylight = side < 0 ? s.leftDaylightM : s.rightDaylightM
        return s.complete && finite(daylight) ? across(s, side * Math.abs(daylight)) : null
      }),
    ).map((coordinates) => lineFeature(coordinates, { side: side < 0 ? 'left' : 'right' })),
  )
}

/**
 * The plan's cut/fill footprint as it was: each interval in one colour by whether its two sections'
 * cut or fill area is larger (`kind`), a side past the section reach drawn out to it and flagged
 * `beyond`, with the preparation margins beside it.
 */
export function dominantFootprint(stations: readonly RoadStation[], reach: number): Feature[] {
  const extent = (s: RoadStation, side: 'Left' | 'Right') => {
    const daylight = side === 'Left' ? s.leftDaylightM : s.rightDaylightM
    if (daylight !== null) return { offset: Math.abs(daylight), beyond: false }
    if (s.groundElevation === null || !s.flags.some((f) => f.startsWith(side) && isBeyondReachFlag(f))) return null
    return { offset: reach, beyond: true }
  }
  return stations.slice(1).flatMap((b, i) => {
    const a = stations[i]
    const al = extent(a, 'Left'),
      bl = extent(b, 'Left'),
      br = extent(b, 'Right'),
      ar = extent(a, 'Right')
    if (!al || !bl || !br || !ar) return []
    const beyond = al.beyond || bl.beyond || br.beyond || ar.beyond
    if (!beyond && (!a.complete || !b.complete)) return []
    const kind = beyond
      ? 'beyond'
      : (a.cutAreaM2 ?? 0) + (b.cutAreaM2 ?? 0) >= (a.fillAreaM2 ?? 0) + (b.fillAreaM2 ?? 0)
        ? 'cut'
        : 'fill'
    return [
      ...(preparationMarginFeatures(a, b) as Feature[]),
      polygonFeature(strip(a, b, -al.offset, ar.offset, -bl.offset, br.offset), {
        chainage: (a.chainage + b.chainage) / 2,
        beyond,
        kind,
      }),
    ]
  })
}

/** The station's ditch bottoms, joined only where both stations have a constructed ditch. */
export function ditchLines(stations: readonly RoadStation[], points: readonly SectionCodePoint[][]): Feature[] {
  return stations.slice(1).flatMap((b, index) => {
    const a = stations[index]
    return (['left', 'right'] as const).flatMap((side) => {
      const pa = points[index].find((p) => p.code === `${side}-ditch-bottom`),
        pb = points[index + 1].find((p) => p.code === `${side}-ditch-bottom`)
      if (!pa || !pb || pa.ground === null || pb.ground === null || pa.design === null || pb.design === null) return []
      const sign = side === 'left' ? -1 : 1
      return [
        lineFeature([across(a, sign * Math.abs(pa.offset)), across(b, sign * Math.abs(pb.offset))], {
          chainage: (a.chainage + b.chainage) / 2,
          kind: `${side}-ditch-bottom`,
        }),
      ]
    })
  })
}

/** One template code through the stations as a plan line, broken where a section does not have it. */
export function codeLine(
  stations: readonly RoadStation[],
  points: readonly SectionCodePoint[][],
  code: string,
): Coordinate[][] {
  return runs(
    stations.map((s, i) => {
      const p = points[i].find((point) => point.code === code)
      return p && (p.design !== null || p.ground !== null) ? across(s, p.offset) : null
    }),
  )
}

// ---- Cut and fill zones -----------------------------------------------------------------------

export type CutFillKind = 'cut' | 'fill'
/** A station's cross-section split into cut and fill: breakpoints left to right and the kind between. */
export interface SectionZones {
  breaks: number[]
  kinds: CutFillKind[]
}

/**
 * Where a section is cut and where fill: the signed height of the ground over the design at each
 * sample, with a breakpoint inserted where the two cross. Only the designed part of the section is
 * read (samples with a design level); null when a sample in it has no ground, so a gap never reads
 * as one or the other. A sample exactly on the design takes the kind of its neighbour.
 */
export function sectionZones(station: RoadStation, basis: 'ground' | 'prepared' = 'ground'): SectionZones | null {
  const samples = station.section.filter((p) => finite(p.design))
  if (samples.length < 2) return null
  const diff: number[] = []
  for (const p of samples) {
    const ground = basis === 'prepared' ? (p.preparedGround ?? p.ground) : p.ground
    if (!finite(ground)) return null
    diff.push(ground - p.design!)
  }
  // A sample on the design reads as its neighbour, so a cut meeting the formation is not split.
  const signs: number[] = diff.map((d) => (Math.abs(d) < 1e-4 ? 0 : Math.sign(d)))
  for (let i = 1; i < signs.length; i++) if (signs[i] === 0) signs[i] = signs[i - 1]
  for (let i = signs.length - 2; i >= 0; i--) if (signs[i] === 0) signs[i] = signs[i + 1]
  if (!signs.some((s) => s !== 0)) signs.fill(1)
  const kindOf = (s: number): CutFillKind => (s > 0 ? 'cut' : 'fill')
  const breaks = [samples[0].offset]
  const kinds: CutFillKind[] = [kindOf(signs[0])]
  for (let i = 1; i < samples.length; i++) {
    if (signs[i] !== signs[i - 1]) {
      // Where the ground crosses the design, linearly between the two samples.
      const a = samples[i - 1],
        b = samples[i]
      const da = diff[i - 1],
        db = diff[i]
      const t = da === db ? 0.5 : Math.max(0, Math.min(1, da / (da - db)))
      const at = a.offset + (b.offset - a.offset) * t
      if (at > breaks[breaks.length - 1] + EPS) {
        breaks.push(at)
        kinds.push(kindOf(signs[i]))
      } else kinds[kinds.length - 1] = kindOf(signs[i])
    }
  }
  breaks.push(samples[samples.length - 1].offset)
  return { breaks, kinds }
}

const sameKinds = (a: SectionZones, b: SectionZones) =>
  a.kinds.length === b.kinds.length && a.kinds.every((k, i) => k === b.kinds[i])

/** The middle of an interval as a station frame: halfway between the two, on their mean bearing. */
function midFrame(a: RoadStation, b: RoadStation): RoadStation {
  const delta = ((((b.bearing - a.bearing) % 360) + 540) % 360) - 180
  return {
    ...a,
    chainage: (a.chainage + b.chainage) / 2,
    coordinate: [(a.coordinate[0] + b.coordinate[0]) / 2, (a.coordinate[1] + b.coordinate[1]) / 2],
    bearing: a.bearing + delta / 2,
  }
}

/**
 * Cut and fill zones between stations, from each section's own split (`sectionZones`). Where two
 * sections split the same way the zones join breakpoint to breakpoint; where they do not, each
 * section's split holds for its half of the interval, so a change is drawn at the middle rather
 * than guessed. An interval with an incomplete section at either end is left out.
 */
export function cutFillZones(stations: readonly RoadStation[], basis: 'ground' | 'prepared' = 'ground'): Feature[] {
  const zones = stations.map((s) => (s.complete ? sectionZones(s, basis) : null))
  return stations.slice(1).flatMap((b, i) => {
    const a = stations[i],
      za = zones[i],
      zb = zones[i + 1]
    if (!za || !zb) return []
    const chainage = (a.chainage + b.chainage) / 2
    if (sameKinds(za, zb))
      return za.kinds.map((kind, k) =>
        polygonFeature(strip(a, b, za.breaks[k], za.breaks[k + 1], zb.breaks[k], zb.breaks[k + 1]), {
          kind,
          chainage,
        }),
      )
    const mid = midFrame(a, b)
    const half = (from: RoadStation, to: RoadStation, z: SectionZones) =>
      z.kinds.map((kind, k) =>
        polygonFeature(strip(from, to, z.breaks[k], z.breaks[k + 1], z.breaks[k], z.breaks[k + 1]), {
          kind,
          chainage,
          split: true,
        }),
      )
    return [...half(a, mid, za), ...half(mid, b, zb)]
  })
}

// ---- Code pairs and materials -----------------------------------------------------------------

/** A fill between two codes, joined only where both stations have both. */
export function codePairStrips(
  stations: readonly RoadStation[],
  points: readonly SectionCodePoint[][],
  from: string,
  to: string,
): Feature[] {
  const at = (i: number, code: string) => points[i].find((p) => p.code === code)?.offset
  return stations.slice(1).flatMap((b, i) => {
    const a = stations[i]
    const af = at(i, from),
      at2 = at(i, to),
      bf = at(i + 1, from),
      bt = at(i + 1, to)
    if (af === undefined || at2 === undefined || bf === undefined || bt === undefined) return []
    if (Math.abs(af - at2) < EPS && Math.abs(bf - bt) < EPS) return []
    return [polygonFeature(strip(a, b, af, at2, bf, bt), { chainage: (a.chainage + b.chainage) / 2 })]
  })
}

/** A surfacing course as the plan shows it: the layer and which side it is on. */
export interface MaterialLayerInfo {
  id: string
  name: string
  materialId?: string
}
const templatesOf = (analysis: RoadAnalysis, fallback: RoadTemplate) => {
  const map = new Map(analysis.engineering?.stations.map((s) => [s.chainage, s.template]))
  return analysis.stations.map((s) => {
    const t = map.get(s.chainage)
    return t ? ('template' in t ? t.template : t) : fallback
  })
}
const SURFACING: SectionLayer = { id: 'surfacing', name: 'Surfacing', side: 'both', depthM: 0 }
const layersOf = (t: RoadTemplate): SectionLayer[] => (t.layers === undefined ? [SURFACING] : t.layers)

/** The courses the road's templates hold, by id, bottom course first. */
export function materialLayers(analysis: RoadAnalysis, fallback: RoadTemplate): MaterialLayerInfo[] {
  const seen = new Map<string, MaterialLayerInfo>()
  for (const t of templatesOf(analysis, fallback))
    for (const layer of layersOf(t))
      if (!seen.has(layer.id))
        seen.set(layer.id, {
          id: layer.id,
          name: layer.name,
          ...(layer.materialId ? { materialId: layer.materialId } : {}),
        })
  return [...seen.values()]
}

/**
 * Each course over its plan footprint: from the centreline out to its bottom edge on each side it
 * is on (`courseStack`: a course with a side slope narrows upward, so the bottom is what the plan
 * sees beside the course above). Bottom course first, so the top course draws over it. A template
 * without layers has one surfacing course the formation's width.
 */
export function materialRegions(analysis: RoadAnalysis, fallback: RoadTemplate): Feature[] {
  const templates = templatesOf(analysis, fallback)
  const stations = analysis.stations
  const widthOf = (s: RoadStation, t: RoadTemplate, layer: SectionLayer, side: 'left' | 'right') => {
    if (layer.side !== 'both' && layer.side !== side) return null
    const formation = side === 'left' ? s.leftWidth : s.rightWidth
    if (t.layers === undefined) return formation
    const course = courseStack(t.layers, side, formation).find((c) => c.layer.id === layer.id)
    return course ? course.bottomWidthM : null
  }
  const out: Feature[] = []
  for (const info of materialLayers(analysis, fallback))
    for (const side of ['left', 'right'] as const) {
      const sign = side === 'left' ? -1 : 1
      for (let i = 1; i < stations.length; i++) {
        const a = stations[i - 1],
          b = stations[i]
        if (!designed(a) || !designed(b)) continue
        const la = layersOf(templates[i - 1]).find((l) => l.id === info.id),
          lb = layersOf(templates[i]).find((l) => l.id === info.id)
        if (!la || !lb) continue
        const wa = widthOf(a, templates[i - 1], la, side),
          wb = widthOf(b, templates[i], lb, side)
        if (wa === null || wb === null || (wa < EPS && wb < EPS)) continue
        out.push(
          polygonFeature(strip(a, b, 0, sign * wa, 0, sign * wb), {
            layer: info.id,
            layerName: info.name,
            side,
            chainage: (a.chainage + b.chainage) / 2,
          }),
        )
      }
    }
  return out
}

// ---- Attribute ranges -------------------------------------------------------------------------

/** A station's value of an attribute, read from the analysis; null where the analysis has none. */
export function attributeValue(s: RoadStation, attribute: PlanAttribute): number | null {
  switch (attribute) {
    case 'grade':
      return finite(s.gradePercent) ? s.gradePercent : null
    case 'abs-grade':
      return finite(s.gradePercent) ? Math.abs(s.gradePercent) : null
    case 'centre-cut-fill':
      return finite(s.groundElevation) && finite(s.designElevation) ? s.groundElevation - s.designElevation : null
    case 'ground-grade':
      return finite(s.groundGradePercent) ? s.groundGradePercent : null
    case 'radius':
      return finite(s.curveRadiusM) ? s.curveRadiusM : null
  }
}

/**
 * Each station's value holds for half the interval either side of it (values are read at the
 * calculated stations, never interpolated), coloured by its range. A value outside every range is
 * not drawn; a value the analysis does not have is drawn in the unknown colour, except a radius,
 * which a tangent simply does not have.
 */
export function attributePieces(
  stations: readonly RoadStation[],
  attribute: PlanAttribute,
  intervals: readonly PlanInterval[],
): { a: RoadStation; b: RoadStation; first: boolean; index: number }[] {
  const out: { a: RoadStation; b: RoadStation; first: boolean; index: number }[] = []
  for (let i = 1; i < stations.length; i++)
    for (const [station, first] of [
      [stations[i - 1], true],
      [stations[i], false],
    ] as const) {
      const value = attributeValue(station, attribute)
      if (value === null && attribute === 'radius') continue
      const index = value === null ? -2 : intervalIndex(intervals, value)
      if (index === -1) continue
      out.push({ a: stations[i - 1], b: stations[i], first, index })
    }
  return out
}

const pieceLabel = (attribute: PlanAttribute, intervals: readonly PlanInterval[], index: number) => {
  if (index < 0) return `${PLAN_ATTRIBUTE_INFO[attribute].label}: unknown`
  const { min, max } = intervals[index]
  const unit = PLAN_ATTRIBUTE_INFO[attribute].unit
  const n = (v: number) => String(Number(v.toFixed(3)))
  return `${n(min)} to ${n(max)}${unit === '%' ? '%' : ` ${unit}`}`
}

/** The attribute as a band along the centreline, one piece per half interval. */
export function attributeBand(
  stations: readonly RoadStation[],
  attribute: PlanAttribute,
  intervals: readonly PlanInterval[],
  unknownColor = UNKNOWN_SHADING_COLOR,
): Feature[] {
  return attributePieces(stations, attribute, intervals).map(({ a, b, first, index }) => {
    const mid = midFrame(a, b)
    return lineFeature(first ? [a.coordinate, mid.coordinate] : [mid.coordinate, b.coordinate], {
      color: index < 0 ? unknownColor : intervals[index].color,
      interval: index,
      legendLabel: pieceLabel(attribute, intervals, index),
    })
  })
}

/** The attribute over the footprint between the catch points (the formation where there are none). */
export function attributeZones(
  stations: readonly RoadStation[],
  attribute: PlanAttribute,
  intervals: readonly PlanInterval[],
  unknownColor = UNKNOWN_SHADING_COLOR,
): Feature[] {
  const extent = (s: RoadStation, side: -1 | 1) =>
    side * Math.abs((side < 0 ? s.leftDaylightM : s.rightDaylightM) ?? (side < 0 ? s.leftWidth : s.rightWidth))
  return attributePieces(stations, attribute, intervals).map(({ a, b, first, index }) => {
    const mid = midFrame(a, b)
    const [from, to] = first ? [a, mid] : [mid, b]
    const left = first ? extent(a, -1) : extent(b, -1),
      right = first ? extent(a, 1) : extent(b, 1)
    return polygonFeature(strip(from, to, left, right, left, right), {
      color: index < 0 ? unknownColor : intervals[index].color,
      interval: index,
      legendLabel: pieceLabel(attribute, intervals, index),
    })
  })
}

// ---- Geometry cache and styling ---------------------------------------------------------------

/** One road's component geometry, built on demand and kept per analysis. */
export interface RoadDisplayGeometry {
  points: () => SectionCodePoint[][]
  formation: () => Feature[]
  edges: () => Feature[]
  slopeStakes: () => Feature[]
  footprint: (reach: number) => Feature[]
  clearing: () => Feature[]
  ditches: () => Feature[]
  codeLine: (code: string) => Coordinate[][]
  cutFill: (basis: 'ground' | 'prepared') => Feature[]
  codePair: (from: string, to: string) => Feature[]
  materials: () => Feature[]
}

const geometryCache = new WeakMap<RoadAnalysis, Map<RoadTemplate, RoadDisplayGeometry>>()
const memo = <T>(make: () => T) => {
  let value: T | undefined
  let made = false
  return () => {
    if (!made) {
      value = make()
      made = true
    }
    return value as T
  }
}
const keyed = <T>(make: (key: string) => T) => {
  const values = new Map<string, T>()
  return (key: string) => {
    if (!values.has(key)) values.set(key, make(key))
    return values.get(key)!
  }
}

/** A road's component geometry, made once per analysis (and fallback template) and only when asked. */
export function roadDisplayGeometry(analysis: RoadAnalysis, fallback: RoadTemplate): RoadDisplayGeometry {
  let byTemplate = geometryCache.get(analysis)
  if (!byTemplate) geometryCache.set(analysis, (byTemplate = new Map()))
  const cached = byTemplate.get(fallback)
  if (cached) return cached
  const stations = analysis.stations
  const points = memo(() => stationCodePoints(analysis, fallback))
  const footprint = keyed((reach) => dominantFootprint(stations, Number(reach)))
  const cutFill = keyed((basis) => cutFillZones(stations, basis as 'ground' | 'prepared'))
  const pairs = keyed((key) => {
    const [from, to] = JSON.parse(key) as [string, string]
    return codePairStrips(stations, points(), from, to)
  })
  const lines = keyed((code) => codeLine(stations, points(), code))
  const geometry: RoadDisplayGeometry = {
    points,
    formation: memo(() => formationPolygons(stations)),
    edges: memo(() => edgeLines(stations)),
    slopeStakes: memo(() => slopeStakeLines(stations)),
    footprint: (reach) => footprint(String(reach)),
    clearing: memo(() => clearingLineFeatures(stations) as Feature[]),
    ditches: memo(() => ditchLines(stations, points())),
    codeLine: lines,
    cutFill: (basis) => cutFill(basis),
    codePair: (from, to) => pairs(JSON.stringify([from, to])),
    materials: memo(() => materialRegions(analysis, fallback)),
  }
  byTemplate.set(fallback, geometry)
  return geometry
}

/** Distinct, readable fills for material courses that have no look of their own. */
export const MATERIAL_PALETTE = ['#a8a29e', '#facc15', '#fb923c', '#84cc16', '#22d3ee', '#c084fc', '#f472b6', '#64748b']
export const CODE_PAIR_PALETTE = ['#16a34a', '#2563eb', '#db2777', '#ea580c', '#0d9488', '#9333ea']
export const CODE_LINE_PALETTE = ['#be123c', '#1d4ed8', '#047857', '#a16207', '#7c3aed', '#0e7490']

/** Style properties a feature carries to the plan's data-driven layers. Widths are points. */
export interface DisplayStyleProps {
  color: string
  /** Line width, points. */
  widthPt: number
  /** A preset dash by name, or `custom:a,b` for a custom one (`displayDashKey`). */
  dash: string
  opacity: number
  legendLabel: string
  legendShape: 'line' | 'area'
  /** A line's width on the ground, metres (`lookProperties`). */
  widthM?: number
  /** A line's repeated mark. */
  markKind?: string
  /** An area's pattern, and its hatch colour and organic settings where set. */
  areaPattern?: string
}

export const displayDashKey = (style: PlanComponentStyle) =>
  style.dash === 'custom' ? `custom:${(style.dashPattern ?? []).join(',')}` : (style.dash ?? 'solid')

const styleProps = (
  style: PlanComponentStyle,
  fallbackColor: string,
  legendLabel: string,
  legendShape: 'line' | 'area',
  opacityOverride?: number,
): DisplayStyleProps => ({
  color: style.color ?? fallbackColor,
  widthPt: style.width ?? 0.75,
  dash: displayDashKey(style),
  // An area drawn as its pattern only has no tint under it.
  opacity: style.noFill ? 0 : (opacityOverride ?? style.opacity ?? 1),
  legendLabel,
  legendShape,
  // A pattern, marks or a width on the ground (`planDisplayLook.ts`); nothing when the look sets none.
  ...lookProperties(style, legendShape),
})

/** What one road draws, by the plan source each part goes to. */
export interface RoadDisplayFeatures {
  corridor: Feature[]
  formation: Feature[]
  edges: Feature[]
  ditches: Feature[]
  /** Slope stakes, code lines and the configuration's shading. */
  display: Feature[]
}

export interface RoadDisplayInput {
  alignmentId: string
  /** The road's own colour, the fallback for its centreline and code lines. */
  roadColor: string
  selected: boolean
  analysis: RoadAnalysis
  template: RoadTemplate
  styles: Record<PlanComponent, ResolvedComponent>
  configuration: PlanDisplayConfiguration
  shading: PlanShading
  /** Section reach, for a batter drawn out past it. */
  reach: number
  /** Draw order among roads: the class's place, 0 on top. */
  rank: number
}

const tag = (features: Feature[], extra: Record<string, unknown>): Feature[] =>
  features.map((f) => ({ ...f, properties: { ...f.properties, ...extra } }))

/**
 * One road's styled components: geometry from the cache, each feature carrying its look
 * (`DisplayStyleProps`) and its road, so the plan's layers draw it data-driven.
 */
export function styledRoadFeatures(input: RoadDisplayInput): RoadDisplayFeatures {
  const { styles, analysis, template, shading, configuration } = input
  const geometry = roadDisplayGeometry(analysis, template)
  const base = { alignmentId: input.alignmentId, selected: input.selected, sortKey: -input.rank }
  const on = (component: PlanComponent) => styles[component].visible
  const props = (component: PlanComponent, shape: 'line' | 'area', label = PLAN_COMPONENT_INFO[component].label) =>
    styleProps(styles[component].style, input.roadColor, label, shape)
  const out: RoadDisplayFeatures = { corridor: [], formation: [], edges: [], ditches: [], display: [] }

  if (on('formation')) out.formation = tag(geometry.formation(), { ...base, ...props('formation', 'area') })
  if (on('road-edges')) out.edges = tag(geometry.edges(), { ...base, ...props('road-edges', 'line') })
  if (on('ditches')) out.ditches = tag(geometry.ditches(), { ...base, ...props('ditches', 'line') })
  if (on('clearing')) out.corridor.push(...tag(geometry.clearing(), { ...base, ...props('clearing', 'line') }))
  if (on('slope-stakes'))
    out.display.push(...tag(geometry.slopeStakes(), { ...base, role: 'line', ...props('slope-stakes', 'line') }))

  // Cut and fill: the dominant footprint keeps the corridor source (the plan as it was); zones go to display.
  const cutFillOn = on('cut') || on('fill')
  if (shading.mode === 'dominant' && cutFillOn)
    for (const f of geometry.footprint(input.reach)) {
      const kind = f.properties?.kind
      if (f.properties?.role === 'site-preparation') {
        out.corridor.push({ ...f, properties: { ...f.properties, ...base, opacity: 0.28 } })
        continue
      }
      if (kind === 'beyond') {
        out.corridor.push({
          ...f,
          properties: {
            ...f.properties,
            ...base,
            color: '#dc2626',
            opacity: 0.28,
            legendLabel: 'Batter past section reach',
          },
        })
        continue
      }
      const component = kind === 'cut' ? 'cut' : 'fill'
      if (!on(component)) continue
      const look = styles[component].style
      out.corridor.push({
        ...f,
        properties: {
          ...f.properties,
          ...base,
          ...styleProps(look, input.roadColor, component === 'cut' ? 'Mostly cut' : 'Mostly fill', 'area'),
        },
      })
    }
  if (shading.mode === 'cut-fill' && cutFillOn)
    for (const f of geometry.cutFill(shading.basis ?? 'ground')) {
      const component = f.properties?.kind === 'cut' ? 'cut' : 'fill'
      if (!on(component)) continue
      out.display.push({
        ...f,
        properties: {
          ...f.properties,
          ...base,
          role: 'fill',
          ...styleProps(styles[component].style, input.roadColor, component === 'cut' ? 'Cut' : 'Fill', 'area'),
        },
      })
    }

  // The configuration's other shading, where the road's class and state draw it.
  if (on('shading')) {
    const opacity = styles.shading.style.opacity ?? 0.45
    if (shading.mode === 'material') {
      const looks = new Map((shading.materials ?? []).map((m) => [m.layer, m]))
      const layers = materialLayers(analysis, template)
      for (const f of geometry.materials()) {
        const id = String(f.properties?.layer)
        const look = looks.get(id)
        if (look?.visible === false) continue
        const index = layers.findIndex((l) => l.id === id)
        out.display.push({
          ...f,
          properties: {
            ...f.properties,
            ...base,
            role: 'fill',
            ...styleProps(
              look?.style ?? {},
              MATERIAL_PALETTE[index % MATERIAL_PALETTE.length],
              String(f.properties?.layerName ?? id),
              'area',
              look?.style?.opacity ?? opacity,
            ),
          },
        })
      }
    }
    if (shading.mode === 'code-pair')
      (shading.pairs ?? []).forEach((pair, index) => {
        for (const f of geometry.codePair(pair.from, pair.to))
          out.display.push({
            ...f,
            properties: {
              ...f.properties,
              ...base,
              role: 'fill',
              ...styleProps(
                pair.style ?? {},
                CODE_PAIR_PALETTE[index % CODE_PAIR_PALETTE.length],
                `${pair.from} – ${pair.to}`,
                'area',
                pair.style?.opacity ?? opacity,
              ),
            },
          })
      })
    if (shading.mode === 'attribute' && shading.attribute && shading.intervals?.length) {
      const unknown = shading.unknownColor ?? UNKNOWN_SHADING_COLOR
      if ((shading.display ?? 'band') === 'band') {
        const widthPt = ((shading.bandWidthMm ?? DEFAULT_BAND_WIDTH_MM) * 72) / 25.4
        for (const f of attributeBand(analysis.stations, shading.attribute, shading.intervals, unknown))
          out.display.push({
            ...f,
            properties: {
              ...f.properties,
              ...base,
              role: 'band',
              widthPt,
              dash: 'solid',
              opacity: 1,
              legendShape: 'line',
            },
          })
      } else
        for (const f of attributeZones(analysis.stations, shading.attribute, shading.intervals, unknown))
          out.display.push({
            ...f,
            properties: { ...f.properties, ...base, role: 'fill', opacity, legendShape: 'area' },
          })
    }
  }

  // Code lines go over the shading, on the selected road.
  if (input.selected)
    (configuration.codeLines ?? []).forEach((entry, index) => {
      const fallback = CODE_LINE_PALETTE[index % CODE_LINE_PALETTE.length]
      const look: PlanComponentStyle = { width: 1, dash: 'solid', ...(entry.style ?? {}) }
      for (const coordinates of geometry.codeLine(entry.code))
        out.display.push(
          lineFeature(coordinates, {
            ...base,
            role: 'line',
            code: entry.code,
            ...styleProps(look, fallback, `Code ${entry.code}`, 'line'),
          }),
        )
    })
  return out
}
