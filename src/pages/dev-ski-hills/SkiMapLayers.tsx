import { useEffect, useMemo, useRef } from 'react'
import type * as maplibregl from 'maplibre-gl'
import { useMap } from '@/components/ui/map'
import { syncFeatureState, type MapFeatureStateById } from '@/components/ui/map-layers'
import { dispatchMobileMapFeatureClick } from '@/components/ui/map-context'
import { addSymbolImage } from '@/lib/mapSheet/mapSymbols'
import { routeFeatures, type DrawnRoute } from './routePlan'
import type { GroundPoint } from '@/lib/geo/terrainFraming'
import { BADGE_PATHS, NO_GO } from './RatingBadge'
import { WINTER } from './winterStyle'
import {
  AREA_COLORS,
  AREA_OPACITY,
  LABEL_ZOOM,
  NUMBER_ZOOM,
  SLOW_OPACITY,
  areaFeatures,
  BOUNDARY_COLOR,
  boundaryFeature,
  boundarySigns,
  hardestRating,
  hillScale,
  LIFT_COLOR,
  liftFeatures,
  RATINGS,
  runFeatures,
  runMatches,
  screenDistance,
  signsAt,
  UNRATED_COLOR,
  ratingColor,
  ROUTE_COLOR,
  SLOW_COLOR,
  stationFeatures,
  type Rating,
  type SkiHill,
  type SkiItem,
} from './skiHill'
import type { BoundarySign } from './hills'
import type { RunReport } from './runReport'

/** The lowest of the hill's layers, so imagery can go under all of them. */
export const SKI_LAYER_ANCHOR = 'ski-areas'
/** The trees stand on the snow, the glades and the slow zones, and under the coloured lines, which no tree may hide. */
export const SKI_TREES_BELOW = 'ski-boundary-halo'
/**
 * The terrain analysis lies over the glades and the groomed snow, so a run's own slope shows, and under the
 * slow zones, the trees and every line and name.
 */
export const SKI_TERRAIN_BELOW = 'ski-slow'

const FONT = ['Montserrat Medium', 'Open Sans Regular', 'Noto Sans Regular', 'Noto Sans CJK JP Regular']
const BOLD = ['Montserrat SemiBold', 'Open Sans Bold', 'Noto Sans Regular', 'Noto Sans CJK JP Regular']
const NOTHING: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
const HIT_LAYERS = ['ski-run', 'ski-run-closed', 'ski-lift', 'ski-boundary', 'ski-areas']
/** Layers whose feature answers a click before the avalanche forecast drawn behind the hill. */
export const SKI_FEATURE_LAYERS: readonly string[] = [...HIT_LAYERS, 'ski-boundary-sign']
/**
 * Run names show from this zoom (`showNames`). Their layers start sooner: a tilted map draws its
 * far side from tiles a level or two coarser, and a layer's own `minzoom` would leave the labels
 * out of those.
 */
const LABEL_TILES = 11
/** How near a line a press has to be: a fingertip, or a mouse. */
const TOUCH_REACH = 18
const MOUSE_REACH = 8
const IMAGE_RATIO = 3
/** Dark enough to read on the areas' own fill. */
const AREA_NAME_COLOR = '#4b3596'

type Expression = maplibregl.ExpressionSpecification
type Filter = maplibregl.FilterSpecification

const ratingPaint: Expression = [
  'match',
  ['get', 'rating'],
  'easy',
  ratingColor('easy'),
  'intermediate',
  ratingColor('intermediate'),
  ['advanced', 'expert'],
  ratingColor('advanced'),
  UNRATED_COLOR,
]
const width = (far: number, near: number): Expression => ['interpolate', ['linear'], ['zoom'], 12, far, 16, near]
const CLOSED: maplibregl.ExpressionFilterSpecification = ['==', ['get', 'closed'], true]
/** A closed run's is nearly the same at every zoom: a dash is so many line widths long, so a line that grew would stretch it. */
const CLOSED_WIDTH = [1.9, 2.6] as const
const OPEN_WIDTH: Expression = ['interpolate', ['linear'], ['zoom'], 12, 1.9, 14, 2.6, 16, 4.4, 18, 7]
const named = (from: number): Filter => ['any', ['get', 'named'], ['>=', ['zoom'], from]] as Filter
const isOne = (ids: readonly string[]): Filter => ['in', ['get', 'id'], ['literal', [...ids]]]
/**
 * A strength for what is chosen or under the mouse, and one for the rest. By feature state: a filter or a list of ids
 * would have every tile of the runs, lifts and areas built again each time the mouse crosses a line.
 */
const whenLit = (on: number, off: number): Expression => ['case', ['boolean', ['feature-state', 'lit'], false], on, off]
/** The sources whose features light up, each by its item's id. */
const LIT_SOURCES = { run: 'ski-runs', lift: 'ski-lifts', area: 'ski-areas' } as const

/** A sign waits for its zoom unseen rather than by a layer's `minzoom`, as the run names do. */
const signOpacity = (hillZoom: number): Expression => {
  const first = (count: number) => ['case', ['<', ['get', 'rank'], count], 1, 0]
  const at = [hillZoom - 1, hillZoom + 1, hillZoom + 2]
  return ['step', ['zoom'], 0, ...at.flatMap((zoom) => [zoom, first(signsAt(zoom, hillZoom))])] as Expression
}

function drawing(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void): ImageData | null {
  const canvas = document.createElement('canvas')
  canvas.width = width * IMAGE_RATIO
  canvas.height = height * IMAGE_RATIO
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.scale(IMAGE_RATIO, IMAGE_RATIO)
  draw(ctx)
  return ctx.getImageData(0, 0, canvas.width, canvas.height)
}

function drawSign(ctx: CanvasRenderingContext2D, rating: Rating | 'none') {
  ctx.fillStyle = ratingColor(rating === 'none' ? null : rating)
  ctx.strokeStyle = '#fff'
  ctx.lineWidth = 1.6
  for (const d of BADGE_PATHS[rating]) {
    const path = new Path2D(d)
    ctx.stroke(path)
    ctx.fill(path)
  }
}

const badge = (rating: Rating | 'none') =>
  drawing(16, 16, (ctx) => {
    ctx.scale(16 / 18, 16 / 18)
    ctx.translate(1, 1)
    drawSign(ctx, rating)
  })

/** The badge of a run reported closed: a red ring and bar, larger than an open run's so it is not missed. */
const noGoBadge = (rating: Rating | 'none') =>
  drawing(22, 22, (ctx) => {
    const { radius, width, bar, scale, color } = NO_GO
    ctx.translate(11, 11)
    ctx.fillStyle = '#fff'
    ctx.beginPath()
    ctx.arc(0, 0, radius + width / 2 + 0.9, 0, 2 * Math.PI)
    ctx.fill()
    ctx.save()
    ctx.scale(scale, scale)
    ctx.translate(-8, -8)
    drawSign(ctx, rating)
    ctx.restore()
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.beginPath()
    ctx.arc(0, 0, radius, 0, 2 * Math.PI)
    ctx.moveTo(-bar, -bar)
    ctx.lineTo(bar, bar)
    ctx.stroke()
  })

/** The plate that hangs along a ski area's rope. */
const boundaryPlate = (sign: BoundarySign) =>
  drawing(66, 42, (ctx) => {
    const plate = (inset: number, radius: number, fill: string) => {
      ctx.fillStyle = fill
      ctx.beginPath()
      ctx.roundRect(inset, inset, 66 - 2 * inset, 42 - 2 * inset, radius)
      ctx.fill()
    }
    plate(0, 5, '#fff')
    plate(1.2, 4, '#1b1b1b')
    plate(2.6, 2.8, '#f7941d')
    ctx.fillStyle = '#1b1b1b'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    const lines =
      sign === 'not-patrolled'
        ? ([
            ['SKI AREA', 11, 14.5],
            ['BOUNDARY', 11, 25.5],
            ['NOT PATROLLED', 6.6, 35],
          ] as const)
        : ([
            ['SKI AREA', 11.5, 19],
            ['BOUNDARY', 11.5, 32],
          ] as const)
    for (const [words, size, y] of lines) {
      ctx.font = `800 ${size}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`
      ctx.fillText(words, 33, y, 57)
    }
  })

/** Down the run, white on its line. Drawn pointing along the line, which runs downhill. */
const arrow = () =>
  drawing(12, 12, (ctx) => {
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 2
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(4.2, 2.8)
    ctx.lineTo(7.8, 6)
    ctx.lineTo(4.2, 9.2)
    ctx.stroke()
  })

/** A tower's crossbar over the cable: nothing else on the map is drawn that way. */
const liftBar = () =>
  drawing(6, 16, (ctx) => {
    ctx.lineCap = 'round'
    for (const [color, width] of [
      ['#fff', 4.6],
      [LIFT_COLOR, 2.2],
    ] as const) {
      ctx.strokeStyle = color
      ctx.lineWidth = width
      ctx.beginPath()
      ctx.moveTo(3, 3)
      ctx.lineTo(3, 13)
      ctx.stroke()
    }
  })

/** Filled where you get on, open where you get off. */
const station = (boards: boolean) =>
  drawing(14, 14, (ctx) => {
    ctx.fillStyle = boards ? LIFT_COLOR : '#fff'
    ctx.strokeStyle = boards ? '#fff' : LIFT_COLOR
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.roundRect(2, 2, 10, 10, 2)
    ctx.fill()
    ctx.stroke()
  })

/** A width in metres on the ground, read from each feature, as pixels at any zoom. */
function groundWidth(latitude: number, more: number): Expression {
  const perMetre = 512 / (40_075_016.7 * Math.cos((latitude * Math.PI) / 180))
  const at = (zoom: number): Expression => ['+', more, ['*', ['get', 'width'], perMetre * 2 ** zoom]]
  return ['interpolate', ['exponential', 2], ['zoom'], 10, at(10), 20, at(20)]
}

function addLayers(
  map: maplibregl.Map,
  hill: SkiHill,
  titles: ReadonlyMap<string, string>,
  report: RunReport | null,
  sign: BoundarySign,
) {
  const keep = (id: string, draw: () => ImageData | null) => {
    const image = map.hasImage(id) ? null : draw()
    if (image) addSymbolImage(map, { id, image, pixelRatio: IMAGE_RATIO })
  }
  for (const rating of [...RATINGS.map((r) => r.id), 'none'] as const) {
    keep(`ski-${rating}`, () => badge(rating))
    keep(`ski-closed-${rating}`, () => noGoBadge(rating))
  }
  keep(`ski-boundary-${sign}`, () => boundaryPlate(sign))
  keep('ski-arrow', arrow)
  keep('ski-lift-bar', liftBar)
  keep('ski-station-on', () => station(true))
  keep('ski-station-off', () => station(false))
  // Written exactly as the basemap writes it, so MapLibre prints it once.
  const credit = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  const source = (id: string, data: GeoJSON.GeoJSON, attribution?: string) =>
    map.addSource(id, {
      type: 'geojson',
      data,
      tolerance: 0.2,
      ...((Object.values(LIT_SOURCES) as string[]).includes(id) && { promoteId: 'id' }),
      ...(attribution && { attribution }),
    })
  source('ski-areas', areaFeatures(hill))
  source('ski-boundary', boundaryFeature(hill))
  source('ski-boundary-signs', boundarySigns(hill))
  source('ski-runs', runFeatures(hill, report, titles), credit)
  source('ski-lifts', liftFeatures(hill, titles))
  source('ski-stations', stationFeatures(hill))
  source('ski-route', NOTHING)
  source('ski-route-ends', NOTHING)
  source('ski-ends', NOTHING)
  source('ski-cursor', NOTHING)

  const round = { 'line-cap': 'round', 'line-join': 'round' } as const
  const areaPaint: Expression = [
    'match',
    ['get', 'kind'],
    'glade',
    AREA_COLORS.glade,
    'park',
    AREA_COLORS.park,
    AREA_COLORS.slope,
  ]
  const latitude = hill.boundary[0][1]
  const layers: maplibregl.LayerSpecification[] = [
    {
      id: 'ski-areas',
      type: 'fill',
      source: 'ski-areas',
      paint: { 'fill-color': areaPaint, 'fill-opacity': whenLit(0.55, AREA_OPACITY) },
    },
    {
      id: 'ski-areas-line',
      type: 'line',
      source: 'ski-areas',
      layout: round,
      paint: { 'line-color': areaPaint, 'line-width': 1.2, 'line-opacity': 0.7 },
    },
    // The groomed snow under the runs, as wide as it is on the ground. One shape, so crossings stay even.
    {
      id: 'ski-groomed-edge',
      type: 'line',
      source: 'ski-runs',
      filter: ['>', ['get', 'width'], 0],
      layout: round,
      paint: { 'line-color': WINTER.groomedEdge, 'line-width': groundWidth(latitude, 1.6), 'line-opacity': 0.8 },
    },
    {
      id: 'ski-groomed',
      type: 'line',
      source: 'ski-runs',
      filter: ['>', ['get', 'width'], 0],
      layout: round,
      paint: { 'line-color': WINTER.groomed, 'line-width': groundWidth(latitude, 0) },
    },
    {
      // About as wide as the groomed run, so it widens with the ground and not with the line.
      id: 'ski-slow',
      type: 'line',
      source: 'ski-runs',
      filter: ['==', ['get', 'slow'], true],
      layout: round,
      paint: {
        'line-color': SLOW_COLOR,
        'line-width': ['interpolate', ['exponential', 1.7], ['zoom'], 12, 7, 17, 60],
        'line-opacity': SLOW_OPACITY,
      },
    },
    {
      id: 'ski-boundary-halo',
      type: 'line',
      source: 'ski-boundary',
      layout: round,
      paint: { 'line-color': BOUNDARY_COLOR, 'line-width': 12, 'line-opacity': 0 },
    },
    {
      id: 'ski-boundary',
      type: 'line',
      source: 'ski-boundary',
      layout: { 'line-join': 'round' },
      paint: { 'line-color': BOUNDARY_COLOR, 'line-width': width(2.8, 3.6), 'line-dasharray': [2.6, 1.5] },
    },
    {
      id: 'ski-served',
      type: 'line',
      source: 'ski-runs',
      filter: isOne([]),
      layout: round,
      paint: { 'line-color': LIFT_COLOR, 'line-width': width(9, 16), 'line-opacity': 0.22 },
    },
    {
      id: 'ski-run-halo',
      type: 'line',
      source: 'ski-runs',
      layout: round,
      paint: { 'line-color': ratingPaint, 'line-width': width(11, 18), 'line-opacity': whenLit(0.4, 0) },
    },
    {
      id: 'ski-run-case',
      type: 'line',
      source: 'ski-runs',
      layout: round,
      paint: {
        'line-color': '#fff',
        'line-width': ['interpolate', ['linear'], ['zoom'], 12, 3.6, 16, 7, 18, 10],
        'line-opacity': 0.9,
      },
    },
    {
      id: 'ski-run',
      type: 'line',
      source: 'ski-runs',
      filter: ['!', CLOSED],
      layout: round,
      paint: { 'line-color': ratingPaint, 'line-width': OPEN_WIDTH },
    },
    {
      id: 'ski-run-closed',
      type: 'line',
      source: 'ski-runs',
      filter: CLOSED,
      layout: { 'line-join': 'round' },
      paint: { 'line-color': ratingPaint, 'line-width': width(...CLOSED_WIDTH), 'line-dasharray': [4, 2] },
    },
    {
      id: 'ski-lift-halo',
      type: 'line',
      source: 'ski-lifts',
      layout: round,
      paint: { 'line-color': LIFT_COLOR, 'line-width': width(12, 18), 'line-opacity': whenLit(0.3, 0) },
    },
    {
      id: 'ski-lift-case',
      type: 'line',
      source: 'ski-lifts',
      layout: round,
      paint: { 'line-color': '#fff', 'line-width': width(4, 5) },
    },
    {
      id: 'ski-lift',
      type: 'line',
      source: 'ski-lifts',
      layout: round,
      paint: { 'line-color': LIFT_COLOR, 'line-width': width(2.2, 2.6) },
    },
    {
      id: 'ski-route-case',
      type: 'line',
      source: 'ski-route',
      layout: round,
      paint: { 'line-color': '#fff', 'line-width': width(7, 11), 'line-opacity': 0.95 },
    },
    {
      id: 'ski-route',
      type: 'line',
      source: 'ski-route',
      layout: round,
      paint: { 'line-color': ROUTE_COLOR, 'line-width': width(4, 7) },
    },
    {
      id: 'ski-ends',
      type: 'circle',
      source: 'ski-ends',
      paint: {
        'circle-radius': 5,
        'circle-color': '#fff',
        'circle-stroke-color': ['get', 'color'],
        'circle-stroke-width': 3,
      },
    },
    {
      id: 'ski-route-ends',
      type: 'circle',
      source: 'ski-route-ends',
      paint: {
        'circle-radius': 10,
        'circle-color': ['get', 'color'],
        'circle-stroke-color': '#fff',
        'circle-stroke-width': 2.5,
      },
    },
    {
      id: 'ski-cursor',
      type: 'circle',
      source: 'ski-cursor',
      paint: {
        'circle-radius': 7,
        'circle-color': '#f59e0b',
        'circle-stroke-color': '#fff',
        'circle-stroke-width': 2.5,
      },
    },
    {
      id: 'ski-run-arrow',
      type: 'symbol',
      source: 'ski-runs',
      minzoom: 14,
      filter: ['!', CLOSED],
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': 60,
        'icon-image': 'ski-arrow',
        'icon-size': ['interpolate', ['linear'], ['zoom'], 14.5, 0.45, 16, 0.7, 18, 1.1],
        'icon-rotation-alignment': 'map',
        'icon-pitch-alignment': 'map',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
      paint: { 'icon-opacity': ['interpolate', ['linear'], ['zoom'], 14.3, 0, 14.8, 1] },
    },
    {
      id: 'ski-lift-bar',
      type: 'symbol',
      source: 'ski-lifts',
      minzoom: 11,
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': 26,
        'icon-image': 'ski-lift-bar',
        'icon-size': width(0.55, 0.85),
        'icon-rotation-alignment': 'map',
        'icon-pitch-alignment': 'map',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    },
    {
      id: 'ski-station',
      type: 'symbol',
      source: 'ski-stations',
      layout: {
        'icon-image': ['case', ['get', 'boards'], 'ski-station-on', 'ski-station-off'],
        'icon-size': width(0.7, 1),
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    },
    {
      // The lowest of the names and signs, so a sign gives way to any name or badge.
      id: 'ski-boundary-sign',
      type: 'symbol',
      source: 'ski-boundary-signs',
      layout: {
        'icon-image': `ski-boundary-${sign}`,
        'icon-size': width(0.85, 1.1),
        'icon-rotation-alignment': 'viewport',
        'icon-pitch-alignment': 'viewport',
        'symbol-sort-key': ['get', 'rank'],
      },
      paint: { 'icon-opacity': signOpacity(hillScale(hill).zoom) },
    },
    {
      id: 'ski-area-name',
      type: 'symbol',
      source: 'ski-areas',
      minzoom: 13.5,
      layout: {
        'text-field': ['get', 'name'],
        'text-font': FONT,
        'text-size': width(10, 13),
        'text-max-width': 7,
      },
      paint: { 'text-color': AREA_NAME_COLOR, 'text-halo-color': '#fff', 'text-halo-width': 1.6 },
    },
    {
      id: 'ski-run-badge',
      type: 'symbol',
      source: 'ski-runs',
      filter: ['!', CLOSED],
      minzoom: LABEL_TILES,
      layout: {
        'symbol-placement': 'line-center',
        'icon-image': ['concat', 'ski-', ['get', 'rating']],
        'icon-size': width(0.75, 1.1),
        'icon-rotation-alignment': 'viewport',
        'icon-pitch-alignment': 'viewport',
        'icon-padding': 1,
      },
    },
    // Above the open runs' badges, and so placed before them.
    {
      id: 'ski-closed-badge',
      type: 'symbol',
      source: 'ski-runs',
      filter: CLOSED,
      minzoom: LABEL_TILES,
      layout: {
        'symbol-placement': 'line-center',
        'icon-image': ['concat', 'ski-closed-', ['get', 'rating']],
        'icon-size': width(0.75, 1.1),
        'icon-rotation-alignment': 'viewport',
        'icon-pitch-alignment': 'viewport',
        'icon-padding': 1,
      },
    },
    {
      // On the line and over its badge's place, so it carries the badge itself; where a name does
      // not fit, the badge alone is drawn. `line` would join a run's pieces and lose their ratings.
      id: 'ski-run-name',
      type: 'symbol',
      source: 'ski-runs',
      minzoom: LABEL_TILES,
      filter: named(NUMBER_ZOOM),
      layout: {
        'symbol-placement': 'line-center',
        'text-field': [
          'format',
          ['image', ['concat', ['case', CLOSED, 'ski-closed-', 'ski-'], ['get', 'rating']]],
          { 'vertical-align': 'center' },
          ['concat', ' ', ['get', 'label']],
          { 'vertical-align': 'center' },
        ],
        'text-font': BOLD,
        'text-size': width(10, 14),
        'text-max-angle': 38,
        'text-pitch-alignment': 'viewport',
        'text-padding': 1,
      },
      paint: { 'text-color': ratingPaint, 'text-halo-color': '#fff', 'text-halo-width': 2 },
    },
    {
      id: 'ski-lift-name',
      type: 'symbol',
      source: 'ski-lifts',
      filter: named(NUMBER_ZOOM),
      layout: {
        'symbol-placement': 'line-center',
        'text-field': ['get', 'name'],
        'text-font': BOLD,
        'text-size': width(10, 14),
        'text-max-angle': 80,
        'text-pitch-alignment': 'viewport',
      },
      paint: { 'text-color': '#fff', 'text-halo-color': LIFT_COLOR, 'text-halo-width': 2.4 },
    },
    {
      id: 'ski-route-end-name',
      type: 'symbol',
      source: 'ski-route-ends',
      layout: {
        'text-field': ['get', 'label'],
        'text-font': BOLD,
        'text-size': 12,
        'text-allow-overlap': true,
      },
      paint: { 'text-color': '#fff' },
    },
    {
      id: 'ski-end-name',
      type: 'symbol',
      source: 'ski-ends',
      layout: {
        'text-field': ['get', 'label'],
        'text-font': BOLD,
        'text-size': 12,
        'text-variable-anchor': ['left', 'right', 'top', 'bottom'],
        'text-radial-offset': 0.9,
        'text-justify': 'auto',
      },
      paint: { 'text-color': '#1f2937', 'text-halo-color': '#fff', 'text-halo-width': 2 },
    },
  ]
  for (const layer of layers) map.addLayer(layer)
  return layers.map((layer) => layer.id)
}

/** Off rather than see-through below their zoom: an unseen name still keeps the no-go marks out of its place. */
function showNames(map: maplibregl.Map) {
  const visibility = map.getZoom() >= LABEL_ZOOM ? 'visible' : 'none'
  for (const id of ['ski-run-name', 'ski-run-badge'])
    if (map.getLayoutProperty(id, 'visibility') !== visibility) map.setLayoutProperty(id, 'visibility', visibility)
}

/** What is lit on each of `LIT_SOURCES`. */
type Lit = Partial<Record<string, MapFeatureStateById>>

/** Lights up what is chosen or under the mouse. `before` is what these layers have lit; the answer is what they have now. */
function lightUp(map: maplibregl.Map, items: readonly (SkiItem | null | undefined)[], before: Lit): Lit {
  if (!map.getLayer('ski-run')) return before
  const lit: Lit = {}
  let boundary = false
  for (const item of items) {
    if (item?.type === 'boundary') boundary = true
    else if (item) lit[LIT_SOURCES[item.type]] = { ...lit[LIT_SOURCES[item.type]], [item.id]: { lit: true } }
  }
  for (const source of Object.values(LIT_SOURCES)) syncFeatureState(map, source, before[source], lit[source] ?? {})
  map.setPaintProperty('ski-boundary-halo', 'line-opacity', boundary ? 0.32 : 0)
  return lit
}

/** Marks the runs a chosen lift serves, and fades the runs a filter leaves out. */
function paintState(map: maplibregl.Map, selected: SkiItem | null, ratings: ReadonlySet<Rating>) {
  if (!map.getLayer('ski-run')) return
  map.setFilter('ski-served', isOne(selected?.type === 'lift' ? selected.lift.runs : []))
  const kept = [...ratings]
  const chosen = selected?.type === 'run' ? [selected.id] : []
  const strength = (full: number): number | Expression =>
    kept.length
      ? [
          'case',
          ['any', ['in', ['get', 'rating'], ['literal', kept]], ['in', ['get', 'id'], ['literal', chosen]]],
          full,
          full * 0.14,
        ]
      : full
  map.setPaintProperty('ski-run', 'line-opacity', strength(1))
  map.setPaintProperty('ski-run-closed', 'line-opacity', strength(1))
  map.setPaintProperty('ski-slow', 'line-opacity', strength(SLOW_OPACITY))
  map.setPaintProperty('ski-run-case', 'line-opacity', strength(0.9))
  map.setPaintProperty('ski-run-name', 'text-opacity', strength(1))
  map.setPaintProperty('ski-run-badge', 'icon-opacity', strength(1))
  map.setFilter(
    'ski-run-arrow',
    kept.length ? ['all', ['!', CLOSED], ['in', ['get', 'rating'], ['literal', kept]]] : ['!', CLOSED],
  )
  // A closed run is marked on the whole hill too, as many as there is room for.
  map.setPaintProperty('ski-closed-badge', 'icon-opacity', strength(1))
}

const setData = (map: maplibregl.Map, id: string, data: GeoJSON.GeoJSON) =>
  (map.getSource(id) as maplibregl.GeoJSONSource | undefined)?.setData(data)

/** The two ends of a line and their heights, so the drop can be read off the map. */
function endFeatures(item: SkiItem | null): GeoJSON.FeatureCollection {
  if (item?.type !== 'run' && item?.type !== 'lift') return NOTHING
  const line = item.type === 'lift' ? [...item.lift.line].reverse() : (item.run.profile ?? item.run.parts[0].line)
  const color = item.type === 'lift' ? LIFT_COLOR : ratingColor(hardestRating(item.run))
  const end = (point: GroundPoint): GeoJSON.Feature => ({
    type: 'Feature',
    properties: { color, label: `${Math.round(point[2]).toLocaleString('en-CA')} m` },
    geometry: { type: 'Point', coordinates: [point[0], point[1]] },
  })
  return { type: 'FeatureCollection', features: [end(line[0]), end(line[line.length - 1])] }
}

export function SkiMapLayers({
  hill,
  report,
  boundarySign,
  items,
  selected,
  ratings,
  winter,
  cursor,
  route,
  onSelect,
  onPick,
}: {
  hill: SkiHill
  /** What the resort last reported, if it has a report on file. */
  report: RunReport | null
  boundarySign: BoundarySign
  items: readonly SkiItem[]
  selected: SkiItem | null
  ratings: ReadonlySet<Rating>
  /** The winter map, not imagery, which has the cut runs in it already. */
  winter: boolean
  /** A place on the chosen line the profile is pointing at. */
  cursor: [number, number] | null
  route: DrawnRoute | null
  /** Null for a press on nothing. */
  onSelect: (id: string | null) => void
  /** Given while a place is being picked: a press then chooses the place and no run. */
  onPick: ((at: [number, number]) => void) | null
}) {
  const { map, isLoaded } = useMap()
  const byId = useMemo(() => new Map(items.map((item) => [item.id, item])), [items])
  const hovered = useRef<string | null>(null)
  const lit = useRef<Lit>({})
  const latest = useRef({ byId, ratings, onSelect, onPick, selected })
  useEffect(() => {
    latest.current = { byId, ratings, onSelect, onPick, selected }
  })

  useEffect(() => {
    if (!map || !isLoaded) return
    const titles = new Map([...latest.current.byId].map(([id, item]) => [id, item.title]))
    const layerIds = addLayers(map, hill, titles, report, boundarySign)
    // New sources hold no feature state.
    lit.current = {}
    const hillZoom = hillScale(hill).zoom

    const pick = (at: { x: number; y: number }, reach: number): string | null => {
      const found = map.queryRenderedFeatures(
        [
          [at.x - reach, at.y - reach],
          [at.x + reach, at.y + reach],
        ],
        { layers: HIT_LAYERS },
      )
      let best: { id: string; distance: number } | null = null
      for (const id of new Set(found.map((feature) => String(feature.properties.id)))) {
        const item = latest.current.byId.get(id)
        if (!item || item.type === 'area') continue
        if (item.type === 'run' && !runMatches(item.run, latest.current.ratings)) continue
        const lines = item.type === 'run' ? item.run.parts.map((part) => part.line) : [item.points]
        const off = Math.min(
          ...lines.map((line) =>
            screenDistance(
              at,
              line.map((p) => map.project([p[0], p[1]])),
            ),
          ),
        )
        // A lift crosses the runs it serves and is the thinner thing to hit; the boundary gives way to both.
        const distance = off + (item.type === 'lift' ? -3 : item.type === 'boundary' ? reach : 0)
        if (off <= reach && (!best || distance < best.distance)) best = { id, distance }
      }
      if (best) return best.id
      const signs = signsAt(map.getZoom(), hillZoom)
      const sign = map.queryRenderedFeatures([at.x, at.y], { layers: ['ski-boundary-sign'] })[0]
      if (sign && sign.properties.rank < signs) return 'boundary'
      const inside = map.queryRenderedFeatures([at.x, at.y], { layers: ['ski-areas'] })[0]
      return inside ? String(inside.properties.id) : null
    }

    let lastPointer = 'mouse'
    const notePointer = (event: PointerEvent) => {
      lastPointer = event.pointerType
    }
    const canvas = map.getCanvasContainer()
    canvas.addEventListener('pointerdown', notePointer)

    const onClick = (event: maplibregl.MapMouseEvent) => {
      if (event.defaultPrevented) return
      if (latest.current.onPick) {
        latest.current.onPick([event.lngLat.lng, event.lngLat.lat])
        return
      }
      const id = pick(event.point, lastPointer === 'mouse' ? MOUSE_REACH : TOUCH_REACH)
      if (id) dispatchMobileMapFeatureClick(map)
      latest.current.onSelect(id)
    }

    let frame = 0
    const hover = (id: string | null) => {
      if (id === hovered.current) return
      hovered.current = id
      canvas.style.cursor = latest.current.onPick ? 'crosshair' : id ? 'pointer' : ''
      const { byId, selected } = latest.current
      lit.current = lightUp(map, [selected, id === null ? null : byId.get(id)], lit.current)
    }
    const onMove = (event: maplibregl.MapMouseEvent) => {
      if (frame || map.isMoving() || lastPointer === 'touch') return
      const at = event.point
      frame = requestAnimationFrame(() => {
        frame = 0
        hover(pick(at, MOUSE_REACH))
      })
    }
    const onLeave = () => hover(null)
    const onZoom = () => showNames(map)
    onZoom()
    map.on('zoom', onZoom)
    map.on('click', onClick)
    map.on('mousemove', onMove)
    map.on('mouseout', onLeave)
    return () => {
      cancelAnimationFrame(frame)
      canvas.removeEventListener('pointerdown', notePointer)
      canvas.style.cursor = ''
      map.off('zoom', onZoom)
      map.off('click', onClick)
      map.off('mousemove', onMove)
      map.off('mouseout', onLeave)
      if (!map.getStyle()) return
      for (const id of layerIds) if (map.getLayer(id)) map.removeLayer(id)
      for (const id of [
        'ski-areas',
        'ski-boundary',
        'ski-boundary-signs',
        'ski-runs',
        'ski-lifts',
        'ski-stations',
        'ski-route',
        'ski-route-ends',
        'ski-ends',
        'ski-cursor',
      ])
        if (map.getSource(id)) map.removeSource(id)
    }
  }, [map, isLoaded, hill, report, boundarySign])

  useEffect(() => {
    if (map && isLoaded) paintState(map, selected, ratings)
  }, [map, isLoaded, hill, report, boundarySign, selected, ratings])

  useEffect(() => {
    if (!map || !isLoaded) return
    const over = hovered.current === null ? null : byId.get(hovered.current)
    lit.current = lightUp(map, [selected, over], lit.current)
  }, [map, isLoaded, hill, report, boundarySign, selected, byId])

  useEffect(() => {
    if (map && isLoaded) setData(map, 'ski-ends', endFeatures(selected))
  }, [map, isLoaded, hill, report, selected])

  useEffect(() => {
    if (!map || !isLoaded) return
    setData(
      map,
      'ski-cursor',
      cursor ? { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: cursor } } : NOTHING,
    )
  }, [map, isLoaded, hill, cursor])

  useEffect(() => {
    if (!map || !isLoaded) return
    const [line, ends] = routeFeatures(route)
    setData(map, 'ski-route', line)
    setData(map, 'ski-route-ends', ends)
  }, [map, isLoaded, hill, report, route])

  useEffect(() => {
    if (!map || !isLoaded) return
    for (const id of ['ski-groomed-edge', 'ski-groomed'])
      map.setLayoutProperty(id, 'visibility', winter ? 'visible' : 'none')
  }, [map, isLoaded, hill, report, winter])

  const picking = onPick != null
  useEffect(() => {
    if (!map || !picking) return
    const canvas = map.getCanvasContainer()
    canvas.style.cursor = 'crosshair'
    return () => {
      canvas.style.cursor = ''
    }
  }, [map, picking])

  return null
}
