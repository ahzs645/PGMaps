/**
 * The parts of the Brazil map no shared layer draws: the lines' half-hourly state, the dashes that travel along them,
 * the diamonds of the large assets, the substations' names, and the basemap's own motorways and railways lit up.
 */
import { useEffect, useRef } from 'react'
import type { CanvasSource, ExpressionSpecification, LayerSpecification, SymbolLayerSpecification } from 'maplibre-gl'
import { useMap } from '@/components/ui/map'
import { syncFeatureState, type MapFeatureStateById } from '@/components/ui/map-layers'
import { registerMapLayerOrder } from '@/components/ui/map-layer-order'
import { retainMapImage } from '@pgmaps/geo-toolkit/map/map-images'
import { releaseGeoJsonSource, retainGeoJsonSource } from '@pgmaps/geo-toolkit/map/map-shared-source'
import { useReducedMotion } from '@pgmaps/geo-toolkit/ui/motion'
import { DAYLIGHT_BOUNDS, DAYLIGHT_SIZE, daylightPixels, slotInstant } from './daylight'
import type { Sector } from './data'
import {
  assetFilter,
  DASH_FRAMES,
  DASH_WIDTH,
  dashOpacity,
  FIRE_COLOR,
  fireFilter,
  SECTOR_KEYS,
  SECTORS,
} from './model'

const FRAME_MS = 70
const FLOW_LAYERS = [
  { id: 'brazil-flow-forward', way: 1 },
  { id: 'brazil-flow-back', way: -1 },
] as const

/**
 * Keeps the lines' feature state on the half-hour shown. Render it after the layer that owns `source`: only the values
 * that changed are written, so playing the day repaints without reloading a line.
 */
export function FlowState({ source, state }: { source: string; state: MapFeatureStateById | null }) {
  const { map, isLoaded } = useMap()
  const written = useRef<MapFeatureStateById | undefined>(undefined)
  useEffect(() => {
    if (!map || !isLoaded || !state || !map.getSource(source)) return
    syncFeatureState(map, source, written.current, state)
    written.current = state
  }, [map, isLoaded, source, state])
  // A source made again starts with no state, so everything is written again.
  useEffect(() => () => void (written.current = undefined), [map, source])
  return null
}

const DAYLIGHT = 'brazil-daylight'
/** Day, dusk and night over the country at the half-hour shown, painted in place as the clock moves. */
export function Daylight({
  day,
  slot,
  visible,
  order,
}: {
  day: string
  slot: number
  visible: boolean
  order: number
}) {
  const { map, isLoaded } = useMap()
  const canvas = useRef<HTMLCanvasElement | null>(null)
  useEffect(() => {
    if (!map || !isLoaded) return
    const [west, south, east, north] = DAYLIGHT_BOUNDS
    const drawn = document.createElement('canvas')
    ;[drawn.width, drawn.height] = DAYLIGHT_SIZE
    canvas.current = drawn
    map.addSource(DAYLIGHT, {
      type: 'canvas',
      canvas: drawn,
      animate: false,
      coordinates: [[west, north], [east, north], [east, south], [west, south]], // prettier-ignore
    })
    map.addLayer({
      id: DAYLIGHT,
      type: 'raster',
      source: DAYLIGHT,
      layout: { visibility: 'none' },
      paint: { 'raster-fade-duration': 0 },
    })
    const release = registerMapLayerOrder(map, [DAYLIGHT], order)
    return () => {
      release()
      if (!map.style) return
      if (map.getLayer(DAYLIGHT)) map.removeLayer(DAYLIGHT)
      if (map.getSource(DAYLIGHT)) map.removeSource(DAYLIGHT)
    }
  }, [map, isLoaded, order])
  useEffect(() => {
    if (!map || !isLoaded || !map.getLayer(DAYLIGHT)) return
    if (visible) {
      const pixels = new ImageData(daylightPixels(slotInstant(day, slot)), ...DAYLIGHT_SIZE)
      canvas.current?.getContext('2d')?.putImageData(pixels, 0, 0)
      const source = map.getSource<CanvasSource>(DAYLIGHT)
      // A still canvas is uploaded again only when it starts and stops.
      source?.play()
      source?.pause()
    }
    map.setLayoutProperty(DAYLIGHT, 'visibility', visible ? 'visible' : 'none')
  }, [map, isLoaded, day, slot, visible, order])
  return null
}

/** Black dashes running the way the power goes, on lines carrying more than `MOVING_MW`. Still for reduced motion. */
export function FlowDashes({ source, visible, order }: { source: string; visible: boolean; order: number }) {
  const { map, isLoaded } = useMap()
  const reduced = useReducedMotion()
  useEffect(() => {
    if (!map || !isLoaded) return
    retainGeoJsonSource(map, source)
    for (const { id, way } of FLOW_LAYERS)
      map.addLayer({
        id,
        type: 'line',
        source,
        layout: { visibility: 'none' },
        paint: {
          'line-color': '#000000',
          'line-width': DASH_WIDTH as ExpressionSpecification,
          'line-opacity': dashOpacity(way) as ExpressionSpecification,
          'line-dasharray': [...DASH_FRAMES[0]],
        },
      })
    const release = registerMapLayerOrder(
      map,
      FLOW_LAYERS.map(({ id }) => id),
      order,
    )
    return () => {
      release()
      // The map goes before its children when the page closes.
      if (!map.style) return
      for (const { id } of FLOW_LAYERS) if (map.getLayer(id)) map.removeLayer(id)
      releaseGeoJsonSource(map, source)
    }
  }, [map, isLoaded, source, order])
  useEffect(() => {
    if (!map || !isLoaded) return
    for (const { id } of FLOW_LAYERS)
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visible && !reduced ? 'visible' : 'none')
    if (!visible || reduced) return
    let request = 0
    let shown = -1
    const draw = (time: number) => {
      request = requestAnimationFrame(draw)
      const frame = Math.floor(time / FRAME_MS) % DASH_FRAMES.length
      if (frame === shown) return
      shown = frame
      for (const { id, way } of FLOW_LAYERS)
        if (map.getLayer(id))
          map.setPaintProperty(id, 'line-dasharray', [
            ...DASH_FRAMES[way === 1 ? frame : DASH_FRAMES.length - 1 - frame],
          ])
    }
    request = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(request)
  }, [map, isLoaded, visible, reduced])
  return null
}

const DIAMOND = 64
/** A sector's diamond: its colour with a contrasting core, inside black and white rims that read on any ground. */
function diamond(color: string, core: string) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = DIAMOND
  const context = canvas.getContext('2d')!
  const middle = DIAMOND / 2
  for (const [reach, fill] of [
    [31, '#ffffff'],
    [27, '#000000'],
    [24, color],
    [8, core],
  ] as const) {
    context.fillStyle = fill
    context.beginPath()
    context.moveTo(middle, middle - reach)
    context.lineTo(middle + reach, middle)
    context.lineTo(middle, middle + reach)
    context.lineTo(middle - reach, middle)
    context.fill()
  }
  return context.getImageData(0, 0, DIAMOND, DIAMOND).data
}
const imageId = (sector: string) => `brazil-sector-${sector}`

/** The large assets' marks. Pointing and clicking belong to the circle layer under them, which owns `source`. */
export function AssetDiamonds({
  source,
  sectors,
  visible,
  order,
}: {
  source: string
  sectors: readonly Sector[]
  visible: boolean
  order: number
}) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!map || !isLoaded) return
    const releases = SECTOR_KEYS.map((sector) =>
      retainMapImage(map, {
        id: imageId(sector),
        width: DIAMOND,
        height: DIAMOND,
        pixelRatio: 2,
        data: diamond(SECTORS[sector].color, SECTORS[sector].core),
      }),
    )
    return () => releases.forEach((release) => release())
  }, [map, isLoaded])
  return (
    <SymbolLayer
      id="brazil-assets"
      source={source}
      visible={visible}
      order={order}
      filter={assetFilter(sectors) as unknown as ExpressionSpecification}
      layout={{
        'icon-image': ['concat', 'brazil-sector-', ['get', 'sector']],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 3, 0.42, 7, 0.7, 12, 1],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      }}
    />
  )
}

const FLAME = 'brazil-fire'
/** A small flame with a dark rim, unlike any plant's dot. */
function flame() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = DIAMOND
  const context = canvas.getContext('2d')!
  const drop = (size: number, bottom: number) => {
    context.beginPath()
    context.moveTo(32, bottom - size * 1.5)
    context.bezierCurveTo(32 + size * 0.2, bottom - size, 32 + size * 0.75, bottom - size * 0.85, 32 + size * 0.6, bottom - size * 0.35) // prettier-ignore
    context.bezierCurveTo(32 + size * 0.45, bottom, 32 - size * 0.45, bottom, 32 - size * 0.6, bottom - size * 0.35)
    context.bezierCurveTo(32 - size * 0.7, bottom - size * 0.75, 32 - size * 0.15, bottom - size * 0.9, 32, bottom - size * 1.5) // prettier-ignore
    context.closePath()
  }
  context.lineJoin = 'round'
  drop(36, 59)
  context.strokeStyle = '#0b0b0b'
  context.lineWidth = 7
  context.stroke()
  context.fillStyle = FIRE_COLOR
  context.fill()
  drop(18, 56)
  context.fillStyle = '#ffe08a'
  context.fill()
  return context.getImageData(0, 0, DIAMOND, DIAMOND).data
}

/** The fires' marks, over the unseen circles that own `source` and answer the pointer. */
export function FireMarks({
  source,
  asked,
  visible,
  order,
}: {
  source: string
  asked: boolean
  visible: boolean
  order: number
}) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!map || !isLoaded) return
    return retainMapImage(map, { id: FLAME, width: DIAMOND, height: DIAMOND, pixelRatio: 2, data: flame() })
  }, [map, isLoaded])
  return (
    <SymbolLayer
      id="brazil-fires"
      source={source}
      visible={visible}
      order={order}
      filter={fireFilter(asked) as unknown as ExpressionSpecification}
      layout={{
        'icon-image': FLAME,
        // One by a line is larger.
        'icon-size': [
          'interpolate', ['linear'], ['zoom'],
          3, ['case', ['==', ['get', 'near'], 1], 0.42, 0.22],
          12, ['case', ['==', ['get', 'near'], 1], 0.8, 0.5],
        ], // prettier-ignore
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'symbol-sort-key': ['get', 'near'],
      }}
    />
  )
}

/** One symbol layer over a source another layer owns. `layout` and `paint` are read once. */
export function SymbolLayer({
  id,
  source,
  visible,
  order,
  filter,
  minZoom,
  layout,
  paint,
}: {
  id: string
  source: string
  visible: boolean
  order: number
  filter?: ExpressionSpecification
  minZoom?: number
  layout: NonNullable<SymbolLayerSpecification['layout']>
  paint?: SymbolLayerSpecification['paint']
}) {
  const { map, isLoaded } = useMap()
  const spec = useRef({ layout, paint, minZoom })
  useEffect(() => {
    if (!map || !isLoaded) return
    const { layout, paint, minZoom } = spec.current
    retainGeoJsonSource(map, source)
    map.addLayer({
      id,
      type: 'symbol',
      source,
      ...(minZoom !== undefined && { minzoom: minZoom }),
      layout: { ...layout, visibility: 'none' },
      ...(paint && { paint }),
    })
    const release = registerMapLayerOrder(map, [id], order)
    return () => {
      release()
      if (!map.style) return
      if (map.getLayer(id)) map.removeLayer(id)
      releaseGeoJsonSource(map, source)
    }
  }, [map, isLoaded, id, source, order])
  const chosen = JSON.stringify(filter ?? null)
  useEffect(() => {
    if (map && isLoaded && map.getLayer(id)) map.setFilter(id, JSON.parse(chosen) as ExpressionSpecification | null)
  }, [map, isLoaded, id, chosen])
  useEffect(() => {
    if (map && isLoaded && map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none')
  }, [map, isLoaded, id, visible])
  return null
}

const ROAD_LAYERS = ['roads', 'transportation'] as const
const WAYS = {
  motorways: {
    // CARTO's tiles name roads in Protomaps' words; OpenMapTiles' are what they used before.
    roads: ['in', ['get', 'kind_detail'], ['literal', ['motorway', 'trunk']]],
    transportation: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk']]],
    color: '#ff9d76',
    width: ['interpolate', ['linear'], ['zoom'], 4, 0.6, 8, 1.4, 12, 3, 16, 7],
    minzoom: 4,
  },
  railways: {
    roads: ['==', ['get', 'kind'], 'rail'],
    transportation: ['==', ['get', 'class'], 'rail'],
    color: '#7fd4e8',
    width: ['interpolate', ['linear'], ['zoom'], 11, 1.2, 13, 2, 16, 4],
    minzoom: 11,
  },
} as const
export type Way = keyof typeof WAYS
export const WAY_COLOR: Record<Way, string> = { motorways: WAYS.motorways.color, railways: WAYS.railways.color }
/** The basemap's tiles hold railways only from here in. */
export const RAIL_ZOOM = WAYS.railways.minzoom

/** Motorways or railways from the basemap's own OpenStreetMap tiles, so turning them on loads nothing new. */
export function BasemapWay({ way, visible, order }: { way: Way; visible: boolean; order: number }) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!map || !isLoaded) return
    const drawn = map
      .getStyle()
      .layers.find((layer) => 'source-layer' in layer && ROAD_LAYERS.some((name) => name === layer['source-layer']))
    if (!drawn || !('source' in drawn) || !('source-layer' in drawn)) return
    const layer = drawn['source-layer'] as (typeof ROAD_LAYERS)[number]
    const { color, width, minzoom, [layer]: filter } = WAYS[way]
    const id = `brazil-${way}`
    map.addLayer({
      id,
      type: 'line',
      source: drawn.source,
      'source-layer': layer,
      minzoom,
      filter: filter as unknown as ExpressionSpecification,
      layout: { visibility: 'none', 'line-join': 'round', 'line-cap': 'butt' },
      paint: { 'line-color': color, 'line-width': width as unknown as ExpressionSpecification, 'line-opacity': 0.9 },
    } as LayerSpecification)
    const release = registerMapLayerOrder(map, [id], order)
    return () => {
      release()
      if (map.style && map.getLayer(id)) map.removeLayer(id)
    }
  }, [map, isLoaded, way, order])
  useEffect(() => {
    const id = `brazil-${way}`
    if (map && isLoaded && map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none')
  }, [map, isLoaded, way, visible])
  return null
}
