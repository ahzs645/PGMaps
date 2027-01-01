import booleanPointInPolygon from '@turf/boolean-point-in-polygon'
import nearestPointOnLine from '@turf/nearest-point-on-line'
import { formatLength } from '@pgmaps/geo-toolkit/format'
import type { ViewReadState } from '@/lib/geo/useWindowAnswer'
import {
  BC_OPEN_LICENCE,
  WFS_SOURCES,
  clampBounds,
  describeCutblock,
  describeForestRoad,
  describeStand,
  layerQueryBounds,
  type CardText,
  type CutblockProperties,
  type ForestRoadProperties,
  type LayerAnswer,
  type StandProperties,
} from '@/maps/outdoors/bcLayers'
import { detailLevel } from '@/maps/outdoors/regionalReads'
import type { Survey as Sketch } from '../field/survey'
import { sketchFeatures } from '@/lib/geo/mapSketch'
import { issuedPositionAt, type FieldIssue } from '../shared/roadDesigner'
import type { Draft } from './design'

export type PlanningContext = {
  sketches: Sketch[]
  issues: FieldIssue[]
  keep: (label: string, kml: string) => Promise<void>
}
export const forestTabs = [
  { value: 'review', label: 'Site' },
  { value: 'blocks', label: 'Blocks' },
  { value: 'road', label: 'Road' },
] as const

export const forestLayers = ['stands', 'cutblocks', 'roads'] as const
export type ForestLayer = (typeof forestLayers)[number]
export const isForestLayer = (id: string): id is ForestLayer => forestLayers.some((key) => key === id)
export type ForestRead = ViewReadState<LayerAnswer<unknown>>
type Point = [number, number]
type Site = { point: Point; zoom: number }
export const forestZoom = WFS_SOURCES.stands.minZoom!
export const roadTypes = [
  { value: 'all', label: 'All roads' },
  { value: 'service', label: 'Service' },
  { value: 'other', label: 'Other' },
] as const
type Type = (typeof roadTypes)[number]['value']
type RoadChoice = { type: Type; retired: boolean }
export const defaultRoads: RoadChoice = { type: 'all', retired: true }

type Survey = {
  tab: (typeof forestTabs)[number]['value']
  draft?: Draft
  site?: Site
  reads: Partial<Record<ForestLayer, ForestRead>>
  pin?: Review
  roads: RoadChoice
}

/** Only the local drawing survives closing the sheet. The map's regional reads
 * and comparison pin are released when it closes. */
export function forestSurvey(memory: { current?: Draft } = {}) {
  let current: Survey = { reads: {}, roads: defaultRoads, tab: 'review', draft: memory.current }
  const listeners = new Set<() => void>()
  const update = (change: Partial<Survey>) => {
    current = { ...current, ...change }
    if (change.draft) memory.current = change.draft
    listeners.forEach((notify) => notify())
  }
  return {
    get: () => current,
    subscribe(notify: () => void) {
      listeners.add(notify)
      return () => {
        listeners.delete(notify)
      }
    },
    focus(point: Point, zoom = current.site?.zoom) {
      if (zoom !== undefined) update({ site: { point, zoom } })
    },
    report(id: ForestLayer, read: ForestRead) {
      update({ reads: { ...current.reads, [id]: read } })
    },
    update,
  }
}
export type ForestSurvey = ReturnType<typeof forestSurvey>

/** The preview uses the designer's fitted road, not the chords between pegs. */
export function draftFeatures({ plan, boundary, road }: Draft, blocks: boolean): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = []
  const add = (geometry: GeoJSON.Geometry, kind: string) =>
    features.push({ type: 'Feature', geometry, properties: { kind } })
  for (const block of plan.blocks) add(block.shapes[0].geometry, 'block')
  const { fill, outline } = sketchFeatures('polygon', 'complete', boundary, null)
  for (const f of (fill.features.length ? fill : outline).features) add(f.geometry, 'boundary')
  if (road.centre) {
    const { line, chainages } = road.centre
    add({ type: 'LineString', coordinates: line }, 'road')
    for (const check of road.checks)
      add({ type: 'Point', coordinates: issuedPositionAt({ centreline: line, chainages }, check.chainage) }, 'check')
  }
  for (const coordinates of blocks ? boundary : road.alignment.points.map((p) => p.coordinate))
    add({ type: 'Point', coordinates }, 'peg')
  return { type: 'FeatureCollection', features }
}

export const coordinate = ([lng, lat]: Point) => lat.toFixed(5) + ', ' + lng.toFixed(5)
export const distance = (metres: number) => formatLength(metres) || '0 m'
export const sectionTitle = { stands: 'Forest inventory', cutblocks: 'Harvest history', roads: 'Nearby road sections' }
export const roadWarning =
  'Straight-line distances to loaded sections only. Verify access, closures and road condition.'
export const roadSelection = ({ type, retired }: RoadChoice) =>
  (type === 'service' ? 'Forest service roads' : type === 'other' ? 'Permit and other roads' : 'All road types') +
  (retired ? ' · Including retired tenures' : ' · Excluding retired tenures')

type Card = CardText & { id: string; nearest?: Point; metres?: number }
export type Result = { cards: Card[]; note?: string; ready: boolean }
export type Review = { point: Point; roads: RoadChoice; results: Record<ForestLayer, Result> }

/** Coordinates are compared to the actual BC query extent, even during an
 * overscan hand-off. Never report a retained older answer as the new site. */
function atSite(id: ForestLayer, site: Site, read: ForestRead | undefined, roads: RoadChoice): Result {
  const waiting = (note: string): Result => ({ cards: [], ready: false, note })
  if (site.zoom < forestZoom || read?.belowMinZoom) return waiting('Zoom in for site details')
  if (read?.error && !read.loading) return waiting('Update failed · ' + read.error)
  if (!read?.data || !read.window || read.loading) return waiting('Loading…')
  const { point, zoom } = site
  const { bounds, level } = read.window
  const [w, s, e, n] = id === 'stands' ? layerQueryBounds('stands', bounds) : clampBounds(bounds)
  if (point[0] < w || point[1] < s || point[0] > e || point[1] > n) return waiting('Move closer to the map centre')
  if (id !== 'stands' && level !== detailLevel(bounds, zoom)) return waiting('Updating map detail…')
  const found = new Map<string, Card>()
  const target: GeoJSON.Point = { type: 'Point', coordinates: point }
  for (const { geometry, properties } of read.data.collection.features) {
    if (id === 'roads') {
      if (geometry.type !== 'LineString' && geometry.type !== 'MultiLineString') continue
      const road = properties as ForestRoadProperties
      if ((!roads.retired && road.retired) || (roads.type !== 'all' && road.fsr !== (roads.type === 'service')))
        continue
      const hit = nearestPointOnLine({ type: 'Feature', geometry, properties: {} }, target, { units: 'meters' })
      const metres = hit.properties.dist
      if (!Number.isFinite(metres) || metres >= (found.get(road.id)?.metres ?? Infinity)) continue
      const [x, y] = hit.geometry.coordinates
      found.set(road.id, { ...describeForestRoad(road), id: road.id, nearest: [x, y], metres })
    } else if (
      (geometry.type === 'Polygon' || geometry.type === 'MultiPolygon') &&
      booleanPointInPolygon(target, geometry)
    ) {
      const row = properties as StandProperties | CutblockProperties
      const card = 'openness' in row ? describeStand(row) : describeCutblock(row)
      found.set(row.id, { ...card, id: row.id })
    }
  }
  const cards = [...found.values()]
  if (id === 'roads') cards.sort((a, b) => a.metres! - b.metres!)
  return {
    ready: true,
    cards: id === 'roads' ? cards.slice(0, 3) : cards,
    note: read.data.truncated ? 'Partial records · Zoom in for more detail' : undefined,
  }
}

export function reviewSite(site: Site, reads: Survey['reads'], roads: RoadChoice): Review {
  return {
    point: site.point,
    roads,
    results: {
      stands: atSite('stands', site, reads.stands, roads),
      cutblocks: atSite('cutblocks', site, reads.cutblocks, roads),
      roads: atSite('roads', site, reads.roads, roads),
    },
  }
}

export const noRecord = (id: ForestLayer) =>
  id === 'roads' ? 'No matching sections in the loaded area' : 'No matching record at this point'
export const cardTitle = (card: Card) =>
  card.metres === undefined ? card.title : distance(card.metres) + ' · ' + card.title

/** Keep the licence, filters, coverage and cautions with shared results. */
export function reportText(site: Review, pin?: Review) {
  const siteText = (review: Review) =>
    [
      coordinate(review.point),
      ...forestLayers.flatMap((id) => {
        const { cards, note, ready } = review.results[id]
        return [
          sectionTitle[id],
          id === 'roads' ? roadSelection(review.roads) : undefined,
          note,
          ready && !cards.length ? noRecord(id) : undefined,
          ...cards.flatMap((card) => [
            cardTitle(card),
            ...card.lines,
            card.caution,
            card.nearest && coordinate(card.nearest),
          ]),
        ]
      }),
    ]
      .filter(Boolean)
      .join('\n')
  return [
    'BC forestry site review',
    siteText(site),
    pin && 'Pinned site\n' + siteText(pin),
    roadWarning,
    BC_OPEN_LICENCE,
  ]
    .filter(Boolean)
    .join('\n\n')
}
