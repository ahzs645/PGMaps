// These pure entries also run in the catalog and camera tests without a DOM.
import {
  createPlanarCoordinates,
  type DrawingPoint,
  type DrawingView,
} from '@pgmaps/geo-toolkit/map/illustration/coordinates'
import { storyPath as prefix } from '@pgmaps/geo-toolkit/map/illustration/timeline'
export { prefix }
export type Point = DrawingPoint
export type Box = [number, number, number, number]
type Feature = { id: string; minZoom: number; maxZoom?: number; hidden?: boolean; base?: boolean }
export type Area = Feature & {
  kind: 'area'
  type: string
  poly: Point[]
  density?: number
  openWood?: boolean
  forestGrid?: import('./vegetation').ForestGrid
  shore?: Point
  fieldWater?: number[]
  settlement?: import('./settlementArt').SettlementArt
  samples?: ArrayLike<number>
  wood?: number
  webs?: [number, number, number, number, number, boolean][]
}
export type Line = Feature & {
  kind: 'line'
  type: string
  name?: string
  pts: Point[]
  travel?: string | [Point, string][]
  weight?: number
  channel?: import('./rivers').Channel
  major?: boolean
  unit?: number
  seed?: number
}
type Lettering = {
  display?: string
  offsets?: Record<number, Point>
  mark?: string
  town?: [number, number, number, number][]
  shifts?: Record<number, Point>
  extent?: Point
  glyphs?: [number, number, number][]
  typeface?: { upright: boolean; weight: number; spread: number; ratio: number }
  cap?: number
  capLimit?: number
  steps?: number[]
  omitted?: boolean
  fadeOut?: [number, number]
  clearance?: ({ step: number; box: Box } | { range: [number, number]; anchor: Point; box: Box })[]
  gloss?: { text: string; ratio: number; steps: number[] }
}
export type Label = Feature &
  Lettering & {
    kind: 'label'
    text: string
    of?: string
    at: Point
    style: string
    size?: number
    rot?: number
    spread?: number
    bold?: boolean
    cut?: 'over' | 'gap'
    along?: Point[]
    centers?: number[]
    translation?: { centers: number[]; advances: number[] }
    advances?: number[]
    junctions?: Point[]
    choices?: Record<number, number>
    smoothPath?: boolean
    fraction?: number
    lift?: number
  }
export type Place = Feature &
  Lettering & {
    detailZ?: number
    unit?: number
    limit?: number
    crossing?: import('./crossings').Crossing
    kind: 'place'
    alt?: string
    name?: string
    at: Point
    symbol: string
    label?: string
  }
export type Stop = Feature & { kind: 'event'; at: Point; title: string; date?: string; text?: string; label?: string }
export type Journey = {
  id: string
  title: string
  tale: string
  travel: string
  box: Box
  stops: Stop[]
  ids: string[]
  roads: { id: string; when: [number, number] }[]
  stopAt: { road: number; at: Point; day: number }[]
  converge?: boolean
}
export type Chapter = {
  roadLength: number
  n: number
  num: number
  part?: string
  title: string
  box: Box
  limit: number
  cast: { at: Point; name: string; ids: string[] }[]
  groups: { t: number; cast: Chapter['cast'] }[]
  legs: { who: string[]; t0: number; t1: number; pts: Point[]; by: string; far: boolean }[]
  scene?: { at: Point; z: number; u: number }
}
export type Book = { id: string; title: string; short: string; chapters: Chapter[] }
export type Landmark = {
  presentation?: import('./crossings').Presentation
  id: string
  name: string
  at: Point
  svg: string
  place?: string
  zMin?: number
  zMax?: number
  scale?: number
  grow?: number
}
export type Plate = {
  ids: string[]
  bounds: Box
  levels: { z: number; rect: Box }[]
}
export type Overview = {
  plates: Plate[]
  bounds: Box
  bands: { box: Box; path: string; width: number; alpha: number }[]
}
export type Atlas = {
  overview: Overview
  peakRatios: number[]
  glossary: Record<string, { name?: string; lit?: string }>
  features: (Area | Line | Label | Place | Stop)[]
  inscriptions: Label[]
  landmarks: Landmark[]
  journeys: Journey[]
  books: Book[]
}
export type Selection = { journey: Journey; step: number } | { book: Book; step: number } | null
export type View = DrawingView

export const clamp = (n: number, min = 0, max = 1) => Math.max(min, Math.min(max, n))
export function fitScale(width: number, height: number) {
  const x = width / 2060,
    y = height / 1430
  return Math.max(Math.min(x, y), Math.min(0.34, Math.max(x, y)))
}
export function home(width: number, height: number): View {
  const fit = fitScale(width, height)
  const portrait = width < 640 && height > width * 1.25
  return { at: [portrait ? 860 : 1000, 625], scale: portrait ? Math.max(fit, height / 1430) : fit, width, height }
}

export const coordinates = createPlanarCoordinates([0, 0, 2000, 1250], 4096)
export const { toLngLat: lngLat, fromLngLat: sheet, zoom, screen } = coordinates

// Keep the smaller span inside the larger one on each axis. At a perfect
// fit the two centre limits coincide. Wide views can slide east and west,
// while a tall viewport can have spare room above and below the sheet.
export function constrainSheet(
  [x, y]: Point,
  scale: number,
  width: number,
  height: number,
  previous?: Pick<View, 'at' | 'scale'>,
): Point {
  const halfWidth = width / (2 * scale)
  const halfHeight = height / (2 * scale)
  function limit(value: number, axis: 0 | 1, half: number, start: number, end: number) {
    const low = start + half
    const high = end - half
    if (low >= high) return clamp(value, high, low)
    // When a zoom crosses from spare paper to cropped artwork, preserve
    // the previous visible edges so the point under the cursor stays put.
    if (previous && scale >= previous.scale) {
      const extra = half * (scale / previous.scale - 1)
      const at = previous.at[axis]
      return clamp(value, Math.min(low, at - extra), Math.max(high, at + extra))
    }
    return clamp(value, low, high)
  }
  // Narrow the ocean margins as the camera approaches the surveyed land.
  const west = Math.max(-30, 270 - 0.9 * halfWidth)
  const east = Math.min(2030, 1740 + 0.9 * halfWidth)
  return [limit(x, 0, halfWidth, west, east), limit(y, 1, halfHeight, -90, 1340)]
}

export const cameraCentre = ([x, y]: Point, scale: number, width: number, reading: boolean): Point => [
  x,
  y + (bottomInset(width, reading) - 14) / (2 * scale),
]
function bottomInset(width: number, reading: boolean) {
  return (width < 640 ? 142 : 80) + (reading ? 58 : 0)
}

export function frame(selection: Selection, width: number, height: number): View {
  const view = home(width, height)
  if (!selection) return view
  const reading = 'book' in selection
  const bottom = bottomInset(width, reading)
  const available = Math.max(80, height - bottom - 14)
  const centre = (at: Point, scale: number): View => ({
    ...view,
    scale,
    at: cameraCentre(at, scale, width, reading),
  })
  if (!reading && selection.step) {
    const { journey, step } = selection
    const stop = journey.stops[step - 1]
    const previous = journey.stops[step - 2]
    let scale = clamp(2.8 * stop.minZoom, 10, 26)
    if (previous) {
      const prior = clamp(2.8 * previous.minZoom, 10, 26)
      if (prior >= 1.3 * stop.minZoom && Math.max(prior / scale, scale / prior) < 1.6) scale = prior
      const dx = previous.at[0] - stop.at[0],
        dy = previous.at[1] - stop.at[1]
      const fit = 0.62 * Math.min((width - 28) / Math.abs(dx), available / Math.abs(dy))
      if (fit >= Math.min(26, 1.3 * stop.minZoom))
        return centre([stop.at[0] + 0.4 * dx, stop.at[1] + 0.4 * dy], Math.min(scale, fit))
    }
    return centre(stop.at, scale)
  }
  const source = reading ? selection.book.chapters[selection.step - 1] : selection.journey
  const [x, y, r, b] = source.box
  const padding = reading ? Math.min(150, 0.16 * width) : 0
  const scale = Math.min(
    (width - 28 - 2 * padding) / Math.max(0.001, r - x),
    (available - (reading ? 92 : 0)) / Math.max(0.001, b - y),
  )
  return centre(
    [(x + r) / 2, (y + b) / 2],
    Math.max(view.scale, Math.min('limit' in source ? source.limit : 12, reading ? scale : scale / 1.15)),
  )
}

export const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1])
export function length(pts: Point[]) {
  let total = 0
  for (let i = 1; i < pts.length; i++) total += distance(pts[i - 1], pts[i])
  return total
}
// The route can change from walking to riding or sailing at a vertex.
// Share the changeover vertex so adjacent strokes meet with no gap.
export function segments(line: Line, fallback: string) {
  const { travel, pts } = line
  if (!Array.isArray(travel)) return [{ id: line.id, travel: travel ?? fallback, first: 0, pts }]
  const changes = travel.map(([point, mode]) => ({
    first: pts.findIndex((p) => p[0] === point[0] && p[1] === point[1]),
    travel: mode,
  }))
  return changes.map(({ first, travel }, i) => ({
    id: i ? line.id + '-' + i : line.id,
    travel,
    first,
    pts: pts.slice(first, i + 1 < changes.length ? changes[i + 1].first + 1 : pts.length),
  }))
}

export function roadProgress(journey: Journey, step: number, index: number, pts: Point[]) {
  if (!step) return pts
  const stop = journey.stopAt[step - 1]
  if (stop.road === index) {
    const nearest = pts.reduce((a, p, i) => (distance(p, stop.at) < distance(pts[a], stop.at) ? i : a), 0)
    return pts.slice(0, nearest + 1)
  }
  if (!journey.converge) return index < stop.road ? pts : []
  const [from, to] = journey.roads[index].when
  return prefix(pts, (stop.day - from) / Math.max(1, to - from))
}

export function readSelection(books: Book[], query: string | null): Selection {
  const match = query?.match(/^(?:([a-z]+)-)?(\d+)$/)
  const book = books.find((b) => b.id === (match?.[1] ?? 'hobbit'))
  return book && match ? { book, step: clamp(Number(match[2]), 1, book.chapters.length) } : null
}

// Full zoom follows the local detail in the survey. A landmark contributes
// detail even when the underlying place symbol has no zoom threshold.
export function surveyZoomLimit(atlas: Pick<Atlas, 'features' | 'landmarks'>) {
  const detail = new Map<number, number>()
  const cell = (n: number) => Math.floor(n / 25)
  const key = (x: number, y: number) => x * 4096 + y
  function record([x, y]: Point, scale: number) {
    const id = key(cell(x), cell(y))
    detail.set(id, Math.max(scale, detail.get(id) ?? 0))
  }
  for (const feature of atlas.features)
    if (feature.kind === 'label' || feature.kind === 'place' || feature.kind === 'event')
      record(feature.at, feature.minZoom)
  for (const landmark of atlas.landmarks) record(landmark.at, 40)
  return (lng: number, lat: number) => {
    const [x, y] = sheet(lng, lat)
    let finest = 0
    for (let i = cell(x) - 1; i <= cell(x) + 1; i++)
      for (let j = cell(y) - 1; j <= cell(y) + 1; j++) finest = Math.max(finest, detail.get(key(i, j)) ?? 0)
    return zoom(clamp(finest * 2.5, 48, 96))
  }
}
