import { useEffect, useMemo, useRef } from 'react'
import type * as maplibregl from 'maplibre-gl'
import { useMap } from '@/components/ui/map'
import { dispatchMobileMapFeatureClick } from '@/components/ui/map-context'
import { addSymbolImage } from '@/lib/mapSheet/mapSymbols'
import type { GroundPoint } from '@/lib/geo/terrainFraming'
import { BADGE_PATHS, NO_GO } from './RatingBadge'
import {
  AREA_COLORS,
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
  SLOW_COLOR,
  type Rating,
  type SkiHill,
  type SkiItem,
} from './skiHill'
import type { BoundarySign } from './hills'
import type { RunReport } from './runReport'

/** The lowest of the hill's layers, so imagery can go under all of them. */
export const SKI_LAYER_ANCHOR = 'ski-areas'

const FONT = ['Montserrat Medium', 'Open Sans Regular', 'Noto Sans Regular', 'Noto Sans CJK JP Regular']
const BOLD = ['Montserrat SemiBold', 'Open Sans Bold', 'Noto Sans Regular', 'Noto Sans CJK JP Regular']
const NOTHING: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
const HIT_LAYERS = ['ski-run', 'ski-run-closed', 'ski-lift', 'ski-boundary', 'ski-areas']
/**
 * Run names show from this zoom (`showNames`). Their layers start sooner: a tilted map draws its
 * far side from tiles a level or two coarser, and a layer's own `minzoom` would leave the labels
 * out of those.
 */
const LABEL_ZOOM = 12.7
const LABEL_TILES = 11
/** How near a line a press has to be: a fingertip, or a mouse. */
const TOUCH_REACH = 18
const MOUSE_REACH = 8
const IMAGE_RATIO = 3
const AREA_OPACITY = 0.32
const SLOW_OPACITY = 0.7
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
/** Nearly the same at every zoom: a dash is so many line widths long, so a line that grew would stretch it. */
const RUN_WIDTH = [1.9, 2.6] as const
const isOne = (ids: readonly string[]): Filter => ['in', ['get', 'id'], ['literal', [...ids]]]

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

function addLayers(map: maplibregl.Map, hill: SkiHill, report: RunReport | null, sign: BoundarySign) {
  const keep = (id: string, draw: () => ImageData | null) => {
    const image = map.hasImage(id) ? null : draw()
    if (image) addSymbolImage(map, { id, image, pixelRatio: IMAGE_RATIO })
  }
  for (const rating of [...RATINGS.map((r) => r.id), 'none'] as const) {
    keep(`ski-${rating}`, () => badge(rating))
    keep(`ski-closed-${rating}`, () => noGoBadge(rating))
  }
  keep(`ski-boundary-${sign}`, () => boundaryPlate(sign))
  // Written exactly as the basemap writes it, so MapLibre prints it once.
  const credit = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  const source = (id: string, data: GeoJSON.GeoJSON, attribution?: string) =>
    map.addSource(id, { type: 'geojson', data, tolerance: 0.2, ...(attribution && { attribution }) })
  source('ski-areas', areaFeatures(hill))
  source('ski-boundary', boundaryFeature(hill))
  source('ski-boundary-signs', boundarySigns(hill))
  source('ski-runs', runFeatures(hill, report), credit)
  source('ski-lifts', liftFeatures(hill))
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
  const layers: maplibregl.LayerSpecification[] = [
    {
      id: 'ski-areas',
      type: 'fill',
      source: 'ski-areas',
      paint: { 'fill-color': areaPaint, 'fill-opacity': AREA_OPACITY },
    },
    {
      id: 'ski-areas-line',
      type: 'line',
      source: 'ski-areas',
      layout: round,
      paint: { 'line-color': areaPaint, 'line-width': 1.2, 'line-opacity': 0.7 },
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
      filter: isOne([]),
      layout: round,
      paint: { 'line-color': ratingPaint, 'line-width': width(11, 18), 'line-opacity': 0.4 },
    },
    {
      id: 'ski-run-case',
      type: 'line',
      source: 'ski-runs',
      layout: round,
      paint: { 'line-color': '#fff', 'line-width': width(3.6, 5.4), 'line-opacity': 0.9 },
    },
    {
      id: 'ski-run',
      type: 'line',
      source: 'ski-runs',
      filter: ['!', CLOSED],
      layout: round,
      paint: { 'line-color': ratingPaint, 'line-width': width(...RUN_WIDTH) },
    },
    {
      id: 'ski-run-closed',
      type: 'line',
      source: 'ski-runs',
      filter: CLOSED,
      layout: { 'line-join': 'round' },
      paint: { 'line-color': ratingPaint, 'line-width': width(...RUN_WIDTH), 'line-dasharray': [4, 2] },
    },
    {
      id: 'ski-lift-halo',
      type: 'line',
      source: 'ski-lifts',
      filter: isOne([]),
      layout: round,
      paint: { 'line-color': LIFT_COLOR, 'line-width': width(12, 18), 'line-opacity': 0.3 },
    },
    {
      id: 'ski-lift-case',
      type: 'line',
      source: 'ski-lifts',
      layout: round,
      paint: { 'line-color': '#fff', 'line-width': width(4.4, 8) },
    },
    {
      id: 'ski-lift',
      type: 'line',
      source: 'ski-lifts',
      layout: round,
      paint: { 'line-color': LIFT_COLOR, 'line-width': width(2.6, 4.4) },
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
      // The lowest of the symbols, so a sign gives way to any name or badge.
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
      filter: ['!=', ['get', 'label'], ''],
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

/** Lights up what is chosen or under the mouse, and fades the runs a filter leaves out. */
function paintState(
  map: maplibregl.Map,
  selected: SkiItem | null,
  hovered: string | null,
  ratings: ReadonlySet<Rating>,
) {
  if (!map.getLayer('ski-run')) return
  const lit = [selected?.id, hovered].filter((id): id is string => id != null)
  map.setFilter('ski-run-halo', isOne(lit))
  map.setFilter('ski-lift-halo', isOne(lit))
  map.setFilter('ski-served', isOne(selected?.type === 'lift' ? selected.lift.runs : []))
  map.setPaintProperty('ski-boundary-halo', 'line-opacity', lit.includes('boundary') ? 0.32 : 0)
  map.setPaintProperty('ski-areas', 'fill-opacity', [
    'case',
    ['in', ['get', 'id'], ['literal', lit]],
    0.55,
    AREA_OPACITY,
  ] as Expression)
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
  cursor,
  onSelect,
}: {
  hill: SkiHill
  /** What the resort last reported, if it has a report on file. */
  report: RunReport | null
  boundarySign: BoundarySign
  items: readonly SkiItem[]
  selected: SkiItem | null
  ratings: ReadonlySet<Rating>
  /** A place on the chosen line the profile is pointing at. */
  cursor: [number, number] | null
  /** Null for a press on nothing. */
  onSelect: (id: string | null) => void
}) {
  const { map, isLoaded } = useMap()
  const byId = useMemo(() => new Map(items.map((item) => [item.id, item])), [items])
  const hovered = useRef<string | null>(null)
  const latest = useRef({ byId, ratings, onSelect, selected })
  useEffect(() => {
    latest.current = { byId, ratings, onSelect, selected }
  })

  useEffect(() => {
    if (!map || !isLoaded) return
    const layerIds = addLayers(map, hill, report, boundarySign)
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
      const id = pick(event.point, lastPointer === 'mouse' ? MOUSE_REACH : TOUCH_REACH)
      if (id) dispatchMobileMapFeatureClick(map)
      latest.current.onSelect(id)
    }

    let frame = 0
    const hover = (id: string | null) => {
      if (id === hovered.current) return
      hovered.current = id
      canvas.style.cursor = id ? 'pointer' : ''
      paintState(map, latest.current.selected, id, latest.current.ratings)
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
        'ski-ends',
        'ski-cursor',
      ])
        if (map.getSource(id)) map.removeSource(id)
    }
  }, [map, isLoaded, hill, report, boundarySign])

  useEffect(() => {
    if (map && isLoaded) paintState(map, selected, hovered.current, ratings)
  }, [map, isLoaded, hill, report, selected, ratings])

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

  return null
}
