/** A ski hill's file, and what the page reads out of it. DOM-free. */
import type { LegendEntry, LegendSection } from '@/lib/mapApps/legend'
import { formatNumber } from '@/lib/format'
import { groundMetres, uphillView, type GroundPoint } from '@/lib/geo/terrainFraming'
import { NO_GO } from './badgePaths'
import { runPieces, type RunReport } from './runReport'
import { AGE_BANDS, type NordicReport, type NordicTrail } from './nordicPulse'
import { nordicLegend, STATUS, type NordicColour } from './nordicReport'
import { pointInRing } from '@/lib/geo/pointInRing'

export type Rating = 'easy' | 'intermediate' | 'advanced' | 'expert'
export type LiftKind = 'gondola' | 'chair' | 'surface' | 'carpet'
export type AreaKind = 'glade' | 'park' | 'slope'
/** Who a summer trail is for, as far as OpenStreetMap says. */
export type TrailUse = 'bike' | 'foot' | 'both' | 'coaster'

export interface SkiRun {
  id: string
  /** Present only in the dated Nordic report view. */
  nordicTrail?: NordicTrail
  /** Mapped distance beyond the reported trace. No status is inferred on these branches. */
  osmExtraM?: number
  name: string | null
  /** Shaded as a slow area, end to end, on the resort's trail map. */
  slow: boolean
  park: boolean
  gladed: boolean
  groomed: boolean | null
  /** Along the longest way down, joined across the parts. */
  lengthM: number
  dropM: number
  topM: number
  bottomM: number
  averageGrade: number
  /** Over the steepest 100 m; null on a shorter run. */
  steepestGrade: number | null
  /** The longest way down when the run has several parts; otherwise its one part. */
  profile: GroundPoint[] | null
  /** OpenStreetMap cuts a run where its rating changes, so each part keeps its own. */
  parts: Array<{
    way: number
    rating: Rating | null
    line: GroundPoint[]
    conditions?: Pick<NordicTrail['parts'][number], 'groomed' | 'trackset'> & Pick<NordicTrail, 'status'>
    /** Marked in OpenStreetMap as lit after dark. One without it is not known to be dark. */
    lit?: boolean
  }>
  /** A summer trail's: null where the map does not say. */
  use?: TrailUse | null
  /** A summer trail mapped as one way, the way its line goes. */
  oneWay?: boolean
}

export interface SkiLift {
  id: string
  /** Its OpenStreetMap way, which a ride package's lift carries too. */
  way?: number
  name: string | null
  kind: LiftKind
  seats: number | null
  /** People an hour, minutes to the top and the outline of the station at each end, as mapped: the ride's lifts run by them. */
  perHour?: number | null
  rideMinutes?: number | null
  stations?: { bottom?: [number, number][]; top?: [number, number][] }
  /** Bottom to top. */
  line: GroundPoint[]
  lengthM: number
  topM: number
  bottomM: number
  /** Runs that start near the top of the lift; in summer, trails that pass it. */
  runs: string[]
  /** In summer: whether the resort says it runs then. One that it does not name is not known to be shut. */
  summer?: boolean
}

export interface SkiArea {
  id: string
  name: string | null
  kind: AreaKind
  rating: Rating | null
  /** Each piece's outline, then its holes; the largest piece first. */
  polygons: GroundPoint[][][]
}

/** A named peak or place on the hill or round it, from OpenStreetMap. */
export interface SkiPlace {
  id: string
  name: string
  kind: 'peak' | 'town' | 'locality'
  /** A peak's height where the map gives one. */
  elevationM: number | null
  at: [number, number]
}

/** A lamp post somebody read off an air photo by hand (`scripts/ski-hills/floodlights.json`). */
export interface LampPost {
  at: [number, number]
  /** What stands there looks like a light and may not be one. */
  probable?: boolean
}

export interface HillFloodlights {
  /** The day the photo was taken. */
  date: string
  credit: string
  posts: LampPost[]
}

export interface SkiHill {
  id: string
  nordicReport?: NordicReport
  /** Original section links and GPX legs resolve to the combined trail on the winter ground map. */
  nordicWays?: ReadonlyMap<string, string>
  /** Overlapping tours can be selected without duplicating the network. */
  nordicRoutes?: SkiRun[]
  /** Set on the hill `summerHill` makes, whose `runs` are walking and bike trails. */
  season?: 'summer'
  /** Where it is known which lifts run in summer. */
  summerLifts?: { year: number; source: string; read: string } | null
  /** Cross-country trail sections retain OSM direction. Terrain is sampled at cell centres. */
  nordic?: {
    west: number
    north: number
    dx: number
    dy: number
    step: number
    columns: number
    rows: number
    decimetres: number[]
  }
  osmDate: string
  licence: string
  /** A footprint around mapped trails where the ski area has no mapped boundary. */
  approximateExtent?: boolean
  boundary: GroundPoint[]
  /** The stretches of the boundary to draw, where not all of it is (`trailMap.ts`). */
  boundaryParts?: GroundPoint[][]
  runs: SkiRun[]
  lifts: SkiLift[]
  areas: SkiArea[]
  places?: SkiPlace[]
  /** Left out for a hill whose photo nobody has read, which is not known to have none. */
  floodlights?: HillFloodlights
}

/** Canadian signs: green circle, blue square, black diamond, two black diamonds. */
export const RATINGS: ReadonlyArray<{ id: Rating; label: string; color: string }> = [
  { id: 'easy', label: 'Easier', color: '#2f9e1b' },
  { id: 'intermediate', label: 'More difficult', color: '#1272b6' },
  { id: 'advanced', label: 'Most difficult', color: '#111111' },
  { id: 'expert', label: 'Experts only', color: '#111111' },
]
export const UNRATED_COLOR = '#6b7280'
export const LIFT_COLOR = '#d81e28'
export const BOUNDARY_COLOR = '#e8850c'
export const SLOW_COLOR = '#f2dc3c'
export const ROUTE_COLOR = '#7c3aed'
export const LAMP_COLOR = '#ffcf4a'
/** The native trail map and the 3D scene reveal the same names at the same scales. */
export const LABEL_ZOOM = 12.7
export const NUMBER_ZOOM = 15
export const SLOW_OPACITY = 0.7
export const AREA_OPACITY = 0.2
export const AREA_COLORS: Record<AreaKind, string> = { glade: '#8b6fd1', park: '#e0559a', slope: '#64748b' }

export const ratingColor = (rating: Rating | null) => RATINGS.find((r) => r.id === rating)?.color ?? UNRATED_COLOR
export const ratingLabel = (rating: Rating | null) => RATINGS.find((r) => r.id === rating)?.label ?? 'Not rated'

const USE_LABELS: Record<TrailUse, string> = {
  bike: 'Bike trail',
  foot: 'Walking trail',
  both: 'Walking and bike trail',
  coaster: 'Mountain coaster',
}
export const trailKind = (use: TrailUse | null | undefined) => (use ? USE_LABELS[use] : 'Trail')

/** What this hill's lines are called: ski runs, sections of a Nordic trail, or a summer trail. */
export const lineNoun = ({ season, nordic, nordicWays }: Pick<SkiHill, 'season' | 'nordic' | 'nordicWays'>) =>
  season || nordicWays ? 'trail' : nordic ? 'trail section' : 'run'
/** Trails go up and down along their length, so what is said of them is their range of height and not a drop. */
export const byRange = ({ season, nordic }: Pick<SkiHill, 'season' | 'nordic'>) => !!season || !!nordic

const LIFT_LABELS: Record<LiftKind, string> = {
  gondola: 'Gondola',
  chair: 'Chairlift',
  surface: 'Surface lift',
  carpet: 'Magic carpet',
}
export const AREA_LABELS: Record<AreaKind, string> = { glade: 'Gladed area', park: 'Terrain park', slope: 'Open slope' }

const boundaryLabel = (hill: SkiHill) => (hill.approximateExtent ? 'Approximate model extent' : 'Ski area boundary')

/**
 * Use each part of a run, including changes in difficulty along the way. `closedOn` is the day of the
 * resort's report, where the map marks what it says is closed.
 */
export function skiLegend(
  hill: SkiHill,
  route: boolean | 'reported',
  floodlights = false,
  closedOn?: string,
  colour: NordicColour = 'difficulty',
): LegendSection[] {
  const ratings = new Set(hill.runs.flatMap((run) => run.parts.map((part) => part.rating)))
  const runs: LegendEntry[] = RATINGS.filter(({ id }) => ratings.has(id)).map(({ label, color, id }) => ({
    label,
    color,
    symbol: id === 'easy' ? 'point' : id === 'intermediate' ? 'area' : id === 'advanced' ? 'diamond' : 'double-diamond',
  }))
  if (ratings.has(null)) runs.push({ label: ratingLabel(null), color: UNRATED_COLOR, symbol: 'line' })
  const features: LegendEntry[] = []
  if (hill.lifts.length) features.push({ label: 'Lift', color: LIFT_COLOR, symbol: 'line', dashed: true })
  for (const kind of new Set(hill.areas.map((area) => area.kind))) {
    features.push({ label: AREA_LABELS[kind], color: AREA_COLORS[kind], symbol: 'area' })
  }
  if (hill.runs.some((run) => run.slow)) features.push({ label: 'Slow zone', color: SLOW_COLOR, symbol: 'area' })
  if (closedOn) features.push({ label: `Closed on ${closedOn}`, color: NO_GO.color, symbol: 'no-go' })
  if (floodlights && hill.floodlights) features.push({ label: 'Lamp post', color: LAMP_COLOR, symbol: 'point' })
  if (route)
    features.push({
      label: route === 'reported' ? 'Selected route' : 'Planned route',
      color: ROUTE_COLOR,
      symbol: 'line',
    })
  if (hill.boundary.length)
    features.push({ label: boundaryLabel(hill), color: BOUNDARY_COLOR, symbol: 'line', dashed: true })
  return [
    ...(hill.nordicReport ? nordicLegend(hill.nordicReport, colour) : []),
    { title: hill.season ? 'Bike trail difficulty' : 'Trail difficulty', entries: runs },
    { title: 'On the hill', entries: features },
  ]
}

/** The lifts shown going round: all of them in winter, in summer only those the resort says run then. */
export const movingLifts = ({ season, lifts }: Pick<SkiHill, 'season' | 'lifts'>) =>
  season ? lifts.filter(({ summer }) => summer) : lifts

export function liftLabel(lift: SkiLift): string {
  return lift.kind === 'chair' && lift.seats ? `${lift.seats}-seat chairlift` : LIFT_LABELS[lift.kind]
}

/** A run is listed under its hardest part, the one that decides whether to take it. */
export function hardestRating(run: SkiRun): Rating | null {
  const order = RATINGS.map((r) => r.id)
  return run.parts.reduce<Rating | null>(
    (worst, part) =>
      part.rating && (!worst || order.indexOf(part.rating) > order.indexOf(worst)) ? part.rating : worst,
    null,
  )
}

export type SkiItem =
  | { type: 'run'; id: string; title: string; subtitle: string; points: GroundPoint[]; run: SkiRun }
  | { type: 'lift'; id: string; title: string; subtitle: string; points: GroundPoint[]; lift: SkiLift }
  | { type: 'area'; id: string; title: string; subtitle: string; points: GroundPoint[]; area: SkiArea }
  | { type: 'boundary'; id: 'boundary'; title: string; subtitle: string; points: GroundPoint[] }

/** Everything on the hill that can be chosen, in the order Previous and Next step through. */
const PLAIN_RATING: Record<Rating, string> = {
  easy: 'Easy',
  intermediate: 'Intermediate',
  advanced: 'Advanced',
  expert: 'Expert',
}

/** Runs and lifts without a name are told apart by a number, in the order of their OpenStreetMap ways so it stays theirs. */
function numbered<T>(unnamed: readonly T[], kind: (one: T) => string, way: (one: T) => number): Map<T, string> {
  const counts = new Map<string, number>()
  return new Map(
    [...unnamed]
      .sort((a, b) => way(a) - way(b))
      .map((one) => {
        const count = (counts.get(kind(one)) ?? 0) + 1
        counts.set(kind(one), count)
        return [one, `${kind(one)} ${count}`]
      }),
  )
}

export function hillItems(hill: SkiHill, name: string): SkiItem[] {
  const runNames = numbered(
    hill.runs.filter((run) => !run.name),
    (run) => {
      if (run.park) return 'Terrain Park'
      const rating = hardestRating(run)
      return `${rating ? PLAIN_RATING[rating] : 'Unrated'} ${lineNoun(hill)}`
    },
    (run) => run.parts[0].way,
  )
  const parks = hill.runs.filter((run) => run.park)
  if (parks.length === 1 && !parks[0].name) runNames.set(parks[0], 'Terrain Park')
  const liftNames = numbered(
    hill.lifts.filter((lift) => !lift.name),
    (lift) => LIFT_LABELS[lift.kind],
    (lift) => Number(lift.id.replace('lift-', '')),
  )
  const lifts = hill.lifts.map<SkiItem>((lift) => ({
    type: 'lift',
    id: lift.id,
    title: lift.name ?? liftNames.get(lift) ?? LIFT_LABELS[lift.kind],
    subtitle: `${liftLabel(lift)}${lift.summer && hill.summerLifts ? ` · open in summer ${hill.summerLifts.year}` : ''}`,
    points: lift.line,
    lift,
  }))
  const runs = [...hill.runs, ...(hill.nordicRoutes ?? [])].map<SkiItem>((run) => {
    const ratings = RATINGS.filter((r) => run.parts.some((part) => part.rating === r.id)).map((r) => r.label)
    return {
      type: 'run',
      id: run.id,
      title: run.name ?? runNames.get(run) ?? 'Unnamed run',
      subtitle: run.nordicTrail?.route
        ? 'Route · ' + ratingLabel(hardestRating(run))
        : hill.season
          ? [trailKind(run.use), ...ratings].join(', ')
          : ratings.length
            ? ratings.join(', ')
            : 'Not rated',
      points: run.parts.flatMap((part) => part.line),
      run,
    }
  })
  return [
    // The trails are what a summer hill is opened for; most of its lifts stand still.
    ...(hill.season ? [...runs, ...lifts] : [...lifts, ...runs]),
    ...hill.areas.map<SkiItem>((area) => ({
      type: 'area',
      id: area.id,
      title: area.name ?? `Unnamed ${AREA_LABELS[area.kind].toLowerCase()}`,
      subtitle: AREA_LABELS[area.kind],
      points: area.polygons.flatMap(([outline]) => outline),
      area,
    })),
    { type: 'boundary', id: 'boundary', title: name, subtitle: boundaryLabel(hill), points: hill.boundary },
  ]
}

/** Keep the chart, the scrub marker and the printed statistics on the same path. */
export function itemProfile(item: SkiItem) {
  if (item.type !== 'lift' && item.type !== 'run') return
  if (item.type === 'run' && item.run.nordicTrail && !item.run.profile) return
  const line = item.type === 'lift' ? item.lift.line : (item.run.profile ?? item.run.parts[0].line)
  const color = item.type === 'lift' ? LIFT_COLOR : ratingColor(hardestRating(item.run))
  return { ...evenProfile(line), line, color }
}

export function connections(item: SkiItem, hill: SkiHill, byId: ReadonlyMap<string, SkiItem>) {
  const ids =
    item.type === 'lift'
      ? item.lift.runs
      : item.type === 'run'
        ? hill.lifts.filter((lift) => lift.runs.includes(item.id)).map((lift) => lift.id)
        : []
  return ids.flatMap((id) => byId.get(id) ?? [])
}

/** The whole hill faces up its lifts, the long ones counting most; a boundary's own low corner can be off to a side. */
export function hillView(hill: SkiHill): { bearing: number | null; pitch: number } {
  if (!hill.lifts.length) return uphillView(hill.boundary)
  let east = 0
  let north = 0
  for (const lift of hill.lifts) {
    const bottom = lift.line[0]
    const top = lift.line[lift.line.length - 1]
    const rise = Math.max(1, lift.topM - lift.bottomM)
    const { bearing } = uphillView([bottom, top])
    if (bearing == null) continue
    const radians = (bearing * Math.PI) / 180
    east += Math.sin(radians) * rise
    north += Math.cos(radians) * rise
  }
  if (!east && !north) return uphillView(hill.boundary)
  return { bearing: ((Math.atan2(east, north) * 180) / Math.PI + 360) % 360, pitch: 55 }
}

/**
 * Panning stops well outside the boundary, and has to: MapLibre holds the whole screen inside these
 * limits as if the map faced north and lay flat, so tight ones shove a run the camera has just
 * framed off to one side. Two and a half hills each way is clear of that on a phone.
 */
export function panLimits(hill: SkiHill): [[number, number], [number, number]] {
  const lngs = hill.boundary.map((p) => p[0])
  const lats = hill.boundary.map((p) => p[1])
  const west = Math.min(...lngs)
  const east = Math.max(...lngs)
  const south = Math.min(...lats)
  const north = Math.max(...lats)
  const metresPerDegree = 111_195
  const shrink = Math.cos((north * Math.PI) / 180)
  const room = Math.max(4000, 2.5 * metresPerDegree * Math.max(north - south, (east - west) * shrink))
  const up = room / metresPerDegree
  const across = up / shrink
  return [
    [west - across, south - up],
    [east + across, north + up],
  ]
}

/** Heights at equal steps along a line, which is what the profile draws. */
export function evenProfile(line: readonly GroundPoint[], steps = 80): { samples: number[]; distance: number } {
  const at = [0]
  for (let i = 1; i < line.length; i++) at.push(at[i - 1] + groundMetres(line[i - 1], line[i]))
  const distance = at[at.length - 1]
  let next = 1
  const samples = Array.from({ length: steps + 1 }, (_, i) => {
    const want = (distance * i) / steps
    while (next < line.length - 1 && at[next] < want) next++
    const span = at[next] - at[next - 1] || 1
    const part = Math.min(1, Math.max(0, (want - at[next - 1]) / span))
    return Math.round((line[next - 1][2] + (line[next][2] - line[next - 1][2]) * part) * 10) / 10
  })
  return { samples, distance }
}

/** The place a share of the way along a line. */
export function pointAlong(line: readonly GroundPoint[], fraction: number): [number, number] {
  const lengths = line.slice(1).map((p, i) => groundMetres(line[i], p))
  let left = lengths.reduce((a, b) => a + b, 0) * Math.min(1, Math.max(0, fraction))
  for (let i = 0; i < lengths.length; i++) {
    if (left <= lengths[i] || i === lengths.length - 1) {
      const t = lengths[i] ? Math.min(1, left / lengths[i]) : 0
      return [line[i][0] + (line[i + 1][0] - line[i][0]) * t, line[i][1] + (line[i + 1][1] - line[i][1]) * t]
    }
    left -= lengths[i]
  }
  return [line[0][0], line[0][1]]
}

/** Python's `STEEP_WINDOW_M` in `build_hills.py`: the figure on the card and the place on the map are the same stretch. */
const STEEP_WINDOW_M = 100

/** Where a run's steepest 100 m is: from the top in metres, its middle as a share of the run. Null on a shorter run. */
export function steepestPart(line: readonly GroundPoint[]): { fromM: number; middle: number; grade: number } | null {
  const at = [0]
  for (let i = 1; i < line.length; i++) at.push(at[i - 1] + groundMetres(line[i - 1], line[i]))
  const length = at[at.length - 1]
  let best: { from: number; fall: number } | null = null
  let next = 0
  for (let i = 0; i < line.length; i++) {
    const end = at[i] + STEEP_WINDOW_M
    if (end > length) break
    while (at[next] < end) next++
    const share = (end - at[next - 1]) / (at[next] - at[next - 1])
    const height = line[next - 1][2] + (line[next][2] - line[next - 1][2]) * share
    const fall = line[i][2] - height
    if (!best || fall > best.fall) best = { from: at[i], fall }
  }
  return (
    best && {
      fromM: best.from,
      middle: (best.from + STEEP_WINDOW_M / 2) / length,
      grade: (best.fall / STEEP_WINDOW_M) * 100,
    }
  )
}

const lngLat = (line: readonly GroundPoint[]) => line.map((p) => [p[0], p[1]])

/** How wide a run is drawn on the snow, in metres: the widths the ride grooms. Glades and ungroomed runs have none. */
const GROOMED_WIDTH: Record<Rating, number> = { easy: 16, intermediate: 14, advanced: 11, expert: 9 }
const groomedWidth = (run: SkiRun, rating: Rating | null) =>
  run.groomed === false || run.gladed ? 0 : GROOMED_WIDTH[rating ?? 'intermediate']

/** `titles` names the runs and lifts that have no name of their own; the map shows those only close up. */
export function runFeatures(
  hill: SkiHill,
  report: RunReport | null = null,
  titles: ReadonlyMap<string, string> = new Map(),
): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  return {
    type: 'FeatureCollection',
    features: hill.runs.flatMap((run) =>
      runPieces(run, report).map(({ rating, line, state, label, conditions }) => ({
        type: 'Feature' as const,
        properties: {
          id: run.id,
          label: label || (titles.get(run.id) ?? ''),
          named: label !== '',
          rating: rating ?? 'none',
          ...(hill.nordicReport && {
            groomed: AGE_BANDS[conditions?.groomed ?? 'unknown'].color,
            trackset: AGE_BANDS[conditions?.trackset ?? 'unknown'].color,
            status: STATUS[conditions?.status ?? 'unknown'].color,
          }),
          // Nordic trail widths are unknown. Keep the trail
          // stroke without painting the downhill simulator's groomed cut.
          width: byRange(hill) ? 0 : groomedWidth(run, rating),
          // Nordic way order records a survey path, not a permitted travel direction; a summer trail says if it has one.
          arrows: hill.season ? !!run.oneWay : !hill.nordic,
          closed: state === 'closed',
          slow: run.slow,
        },
        geometry: { type: 'LineString' as const, coordinates: lngLat(line) },
      })),
    ),
  }
}

export function liftFeatures(
  hill: SkiHill,
  titles: ReadonlyMap<string, string> = new Map(),
): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  return {
    type: 'FeatureCollection',
    features: hill.lifts.map((lift) => ({
      type: 'Feature',
      properties: { id: lift.id, name: lift.name ?? titles.get(lift.id) ?? '', named: lift.name != null },
      geometry: { type: 'LineString', coordinates: lngLat(lift.line) },
    })),
  }
}

/** Where each lift is boarded and left. */
export function stationFeatures(hill: SkiHill): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: 'FeatureCollection',
    features: hill.lifts.flatMap((lift) =>
      [true, false].map((boards) => {
        const [lng, lat] = boards ? lift.line[0] : lift.line[lift.line.length - 1]
        return {
          type: 'Feature' as const,
          properties: { id: lift.id, boards },
          geometry: { type: 'Point' as const, coordinates: [lng, lat] },
        }
      }),
    ),
  }
}

export function areaFeatures(hill: SkiHill): GeoJSON.FeatureCollection<GeoJSON.MultiPolygon> {
  return {
    type: 'FeatureCollection',
    features: hill.areas.map((area) => ({
      type: 'Feature',
      properties: { id: area.id, name: area.name ?? '', kind: area.kind },
      geometry: { type: 'MultiPolygon', coordinates: area.polygons.map((rings) => rings.map(lngLat)) },
    })),
  }
}

const SIGNS = 16
/** The order signs join in, so that however many show they are spread round the hill. */
const SIGN_ORDER = [0, 8, 4, 12, 2, 10, 6, 14, 1, 9, 5, 13, 3, 11, 7, 15]

/** Where the boundary's signs stand: evenly round it and just outside, so they cover no run. */
export function boundarySigns(hill: SkiHill): GeoJSON.FeatureCollection<GeoJSON.Point> {
  // They warn skiers, so they are not up in summer.
  if (hill.approximateExtent || hill.season) return { type: 'FeatureCollection', features: [] }
  const ring = hill.boundary
  const [lng0, lat0] = ring[0]
  const north = 111_195
  const east = north * Math.cos((lat0 * Math.PI) / 180)
  const flat = ring.map(([lng, lat]) => ({ x: (lng - lng0) * east, y: (lat - lat0) * north }))
  const { size } = hillScale(hill)
  const out = size * 0.045
  const sides = flat.map((a, i) => {
    const b = flat[(i + 1) % flat.length]
    return { a, b, length: Math.hypot(b.x - a.x, b.y - a.y) }
  })
  const around = sides.reduce((sum, side) => sum + side.length, 0)
  const clockwise = sides.reduce((sum, { a, b }) => sum + a.x * b.y - b.x * a.y, 0) < 0 ? 1 : -1
  const fromLine = (x: number, y: number) =>
    Math.min(
      ...sides.map(({ a, b, length }) => {
        const t = length
          ? Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / length ** 2))
          : 0
        return Math.hypot(a.x + (b.x - a.x) * t - x, a.y + (b.y - a.y) * t - y)
      }),
    )
  const features = SIGN_ORDER.flatMap((place, rank): GeoJSON.Feature<GeoJSON.Point>[] => {
    let left = (around * (place + 0.5)) / SIGNS
    const side = sides.find(({ length }) => (left -= length) <= 0) ?? sides[0]
    const along = side.length + left
    const ux = (side.b.x - side.a.x) / side.length
    const uy = (side.b.y - side.a.y) / side.length
    const x = side.a.x + ux * along - uy * out * clockwise
    const y = side.a.y + uy * along + ux * out * clockwise
    // In a notch of the boundary the way out leads back to it.
    if (fromLine(x, y) < out * 0.8) return []
    const coordinates = [lng0 + x / east, lat0 + y / north]
    return [{ type: 'Feature', properties: { id: 'boundary', rank }, geometry: { type: 'Point', coordinates } }]
  })
  return { type: 'FeatureCollection', features }
}

/** The boundary's extent corner to corner in metres, and the zoom at which that is 800 px. */
export function hillScale(hill: SkiHill): { size: number; zoom: number } {
  const lngs = hill.boundary.map((p) => p[0])
  const lats = hill.boundary.map((p) => p[1])
  const size = groundMetres([Math.min(...lngs), Math.min(...lats), 0], [Math.max(...lngs), Math.max(...lats), 0])
  const perPixel = 78_271.5 * Math.cos((lats[0] * Math.PI) / 180)
  return { size, zoom: Math.log2((perPixel * 800) / size) }
}

/** How many of the signs show: four for the whole hill, more as it spreads past the screen. */
export const signsAt = (zoom: number, hillZoom: number) => (zoom < hillZoom + 1 ? 4 : zoom < hillZoom + 2 ? 8 : SIGNS)

export function boundaryFeature(hill: SkiHill): GeoJSON.Feature<GeoJSON.MultiLineString> {
  return {
    type: 'Feature',
    properties: { id: 'boundary' },
    geometry: { type: 'MultiLineString', coordinates: (hill.boundaryParts ?? [hill.boundary]).map(lngLat) },
  }
}

/** How far a screen point is from a drawn line, in pixels. */
export function screenDistance(point: { x: number; y: number }, line: ReadonlyArray<{ x: number; y: number }>): number {
  let best = Infinity
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]
    const dx = line[i].x - a.x
    const dy = line[i].y - a.y
    const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1)))
    best = Math.min(best, Math.hypot(point.x - a.x - dx * t, point.y - a.y - dy * t))
  }
  return best
}

/** Runs the list and the map keep at full strength. No rating chosen means all of them. */
export function runMatches(run: SkiRun, ratings: ReadonlySet<Rating>): boolean {
  return ratings.size === 0 || run.parts.some((part) => part.rating != null && ratings.has(part.rating))
}

/** Whether most of a line lies within the boundary. OpenStreetMap also has lines skiers take beyond it. */
export function mostlyInside(line: readonly GroundPoint[], ring: readonly GroundPoint[]): boolean {
  const inside = line.filter(([x, y]) => {
    return pointInRing(x, y, ring)
  })
  return inside.length * 2 >= line.length
}

/** An area's ground: its pieces less their holes. */
export const areaHectares = (area: SkiArea) =>
  area.polygons.reduce(
    (sum, [outline, ...holes]) =>
      sum + ringHectares(outline) - holes.reduce((cut, hole) => cut + ringHectares(hole), 0),
    0,
  )

/** Ground inside a ring, in hectares, on a plane through its first point: good to a fraction of a percent here. */
export function ringHectares(ring: readonly GroundPoint[]): number {
  if (ring.length < 3) return 0
  const metresPerDegree = 111_195
  const across = metresPerDegree * Math.cos((ring[0][1] * Math.PI) / 180)
  let twice = 0
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]
    const b = ring[(i + 1) % ring.length]
    twice += (a[0] - ring[0][0]) * (b[1] - ring[0][1]) - (b[0] - ring[0][0]) * (a[1] - ring[0][1])
  }
  return Math.abs((twice * across * metresPerDegree) / 2) / 10_000
}

/** A length as it is said: metres, then kilometres. The unit never wraps off its number. */
export const metres = (value: number) =>
  value >= 1000
    ? `${formatNumber(value / 1000, { maximumFractionDigits: 1 })}\u00a0km`
    : `${formatNumber(Math.round(value))}\u00a0m`

/** A difference in height, always in metres, as a hill's vertical is said. */
export const rise = (value: number) => `${formatNumber(Math.round(value))}\u00a0m`

/** The same reference point for the forecast, clock and sun on both platforms. */
export function skiHillPlace(hill: SkiHill) {
  const mean = (axis: 0 | 1) => hill.boundary.reduce((sum, point) => sum + point[axis], 0) / hill.boundary.length
  return { lng: mean(0), lat: mean(1) }
}

/** The names for the map. The ground map's own basemap has the towns, so there only the peaks are added. */
export function placeFeatures(hill: SkiHill, onPicture: boolean): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: (hill.places ?? [])
      .filter(({ kind }) => onPicture || kind === 'peak')
      .map(({ id, name, kind, elevationM, at }) => ({
        type: 'Feature',
        properties: { id, kind, label: elevationM === null ? name : `${name}\n${rise(elevationM)}` },
        geometry: { type: 'Point', coordinates: at },
      })),
  }
}

/** The lamp posts for the map. */
export function floodlightFeatures(hill: SkiHill): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: (hill.floodlights?.posts ?? []).map(({ at, probable }) => ({
      type: 'Feature',
      properties: { probable: !!probable },
      geometry: { type: 'Point', coordinates: at },
    })),
  }
}

/** Where a hill's lamp posts are from, in a sentence. */
export function floodlightsSource({ date, posts }: HillFloodlights): string {
  const probable = posts.filter((post) => post.probable).length
  const day = new Intl.DateTimeFormat('en-CA', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(date))
  return `${posts.length} lamp posts, read off the city's air photo of ${day}${probable ? `; ${probable} of them only probably lights` : ''}.`
}

/** How far apart a hill's lamp posts stand, as the middle one of the ways to the next, in degrees of longitude. */
export function floodlightSpacing(hill: SkiHill): number {
  const posts = hill.floodlights?.posts ?? []
  // A degree north is drawn longer than a degree east by this much, the same all over one hill.
  const north = posts.length ? 1 / Math.cos((posts[0].at[1] * Math.PI) / 180) : 1
  const places = posts.map(({ at: [lng, lat] }) => [lng, lat * north])
  const ways = places
    .map(([x, y], i) =>
      places.reduce((near, [a, b], j) => (i === j ? near : Math.min(near, Math.hypot(a - x, b - y))), Infinity),
    )
    .sort((a, b) => a - b)
  return Number.isFinite(ways[0]) ? ways[ways.length >> 1] : 0
}
