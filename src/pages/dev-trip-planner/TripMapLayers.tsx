import { useEffect, useMemo, useRef, useState } from 'react'
import type { ExpressionSpecification, GeoJSONSource } from 'maplibre-gl'
import { useMap } from '@/components/ui/map'
import { registerMapLayerOrder } from '@/components/ui/map-layer-order'
import { MapCanvasLayer, MapGeoJsonLayer } from '@/components/ui/map-layers'
import { MapRasterHandoff, useMapLayerHandoff } from '@/components/ui/map-raster-handoff'
import { FORECAST_TILE_SIZE, nearestValidTime } from '@/lib/weather/forecastLayers'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { tileTemplate } from '@/lib/weather/geomet'
import { useForecastTimes } from '@/pages/dev-weather/forecastData'
import { TRIP_LABEL_ANCHOR } from './basemaps'
import type { LayerDrawing, TripLayer } from './catalogue'
import { auroraAt, loadAurora, loadCityTemperatures, type AuroraGrid } from './loaders'

/** Data under roads under pins: each group's slot in the map's stack. */
export const ORDER = { raster: 10, features: 20, wave: 30, route: 40, labels: 60, towns: 70, places: 80 } as const

const BASE_LABELS = [TRIP_LABEL_ANCHOR, 'road-numbers', 'villages', 'regions-names', 'towns', 'cities', 'country-names']

/**
 * Keeps the basemap's names over whatever is drawn, so a route or a flood zone never hides a town: they
 * join the toolkit's own stack of layers, which puts every member back in order when one arrives.
 */
export function LabelsOnTop() {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (map && isLoaded) return registerMapLayerOrder(map, BASE_LABELS, ORDER.labels)
  }, [map, isLoaded])
  return null
}

/** The hours a timed layer can show, the run they are from, and the one on show. */
export interface LayerHours {
  times: readonly string[]
  run: string | null
  time: string | null
  error: string | null
}
export function useLayerHours(layer: TripLayer | undefined, picked: string | null): LayerHours {
  const draw = layer?.draw
  const name = draw?.kind === 'timed' ? draw.layer : null
  const state = useForecastTimes(name)
  // Read once: the hour nearest now is chosen when the page opens, and again with each new list of times.
  const [opened] = useState(() => Date.now())
  const ready = name !== null && state.layer === name
  return useMemo(() => {
    const times = ready ? state.times : []
    const time = times.length ? nearestValidTime(times, picked ?? opened) : null
    return { times, run: ready ? state.run : null, time, error: name ? state.error : null }
  }, [ready, state, picked, name, opened])
}

interface DrawProps {
  layer: TripLayer
  hours: LayerHours
  choice: string
}

/** One catalogue layer on whichever map it is inside: the planner's, or a preview's. */
export function CatalogueLayer({ layer, hours, choice }: DrawProps) {
  const { draw } = layer
  if (draw.kind === 'tiles') return <TileLayer id={layer.id} draw={draw} choice={choice} credit={layer.credit} />
  if (draw.kind === 'timed') return <TimedLayer id={layer.id} draw={draw} hours={hours} credit={layer.credit} />
  if (draw.kind === 'aurora') return <AuroraLayer opacity={draw.opacity} />
  return <FeatureLayer id={layer.id} draw={draw} />
}

type Drawn<K extends LayerDrawing['kind']> = Extract<LayerDrawing, { kind: K }>

function TileLayer({ id, draw, choice, credit }: { id: string; draw: Drawn<'tiles'>; choice: string; credit: string }) {
  const url = draw.tiles(choice)
  const handoff = useMapLayerHandoff(`trip-${id}`, { key: url, value: url })
  return (
    <MapRasterHandoff
      handoff={handoff}
      opacity={draw.opacity}
      layer={(tiles) => ({
        tiles: [tiles],
        tileSize: draw.tileSize,
        minZoom: draw.minZoom,
        maxZoom: draw.maxZoom,
        fadeDuration: 150,
        attribution: credit,
        layerOrder: ORDER.raster,
      })}
    />
  )
}

function TimedLayer({
  id,
  draw,
  hours,
  credit,
}: {
  id: string
  draw: Drawn<'timed'>
  hours: LayerHours
  credit: string
}) {
  const { time, run } = hours
  const request = (name: string, style: string) => {
    if (!time) return null
    const tiles = tileTemplate(name, { style, time, ...(run ? { referenceTime: run } : {}), size: FORECAST_TILE_SIZE })
    return { key: tiles, value: tiles }
  }
  const field = useMapLayerHandoff(`trip-${id}`, request(draw.layer, draw.style))
  const over = useMapLayerHandoff(`trip-${id}-over`, draw.over ? request(draw.over.layer, draw.over.style) : null)
  const layer = (order: number) => (tiles: string) => ({
    tiles: [tiles],
    tileSize: FORECAST_TILE_SIZE,
    fadeDuration: 0,
    attribution: credit,
    layerOrder: order,
  })
  return (
    <>
      <MapRasterHandoff handoff={field} opacity={draw.opacity} layer={layer(ORDER.raster)} />
      <MapRasterHandoff handoff={over} opacity={0.75} layer={layer(ORDER.raster + 1)} />
      {id === 'temperature' && <TownTemperatures />}
    </>
  )
}

const NOTHING: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }

function FeatureLayer({ id, draw }: { id: string; draw: Drawn<'features'> }) {
  const [data, setData] = useState(NOTHING)
  const { load, refreshMs } = draw
  useEffect(() => {
    const controller = new AbortController()
    const read = () =>
      load(controller.signal).then(
        (next) => {
          if (controller.signal.aborted) return
          // Tagged, so the readout can tell which layer a feature under the pointer is of.
          setData({
            ...next,
            features: next.features.map((f) => ({ ...f, properties: { ...f.properties, tripLayer: id } })),
          })
        },
        // The last answer stays on the map; the panel says when a layer could not be read.
        () => {},
      )
    void read()
    const timer = refreshMs ? setInterval(read, refreshMs) : undefined
    return () => {
      controller.abort()
      clearInterval(timer)
    }
  }, [id, load, refreshMs])
  return (
    <MapGeoJsonLayer
      data={data}
      color={draw.color}
      lineWidth={draw.width}
      lineOpacity={0.9}
      pointRadius={draw.radius}
      fillOpacity={draw.fillOpacity}
      layerOrder={ORDER.features}
    />
  )
}

const AURORA_SIZE = 720
/** Web Mercator's own square: the whole world, north and south to 85 degrees. */
const WORLD: [[number, number], [number, number], [number, number], [number, number]] = [
  [-180, 85.0511],
  [180, 85.0511],
  [180, -85.0511],
  [-180, -85.0511],
]
const AURORA_COLOURS = [
  [3, 52, 211, 153, 0],
  [10, 52, 211, 153, 150],
  [30, 163, 230, 53, 200],
  [60, 250, 204, 21, 220],
  [90, 249, 115, 22, 235],
] as const

export function paintAurora(grid: AuroraGrid): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = AURORA_SIZE
  const context = canvas.getContext('2d')!
  const image = context.createImageData(AURORA_SIZE, AURORA_SIZE)
  for (let y = 0; y < AURORA_SIZE; y++) {
    const latitude = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / AURORA_SIZE))) * 180) / Math.PI
    for (let x = 0; x < AURORA_SIZE; x++) {
      const chance = auroraAt(grid, ((x + 0.5) / AURORA_SIZE) * 360 - 180, latitude)
      if (chance <= AURORA_COLOURS[0][0]) continue
      const above = AURORA_COLOURS.findIndex((stop) => stop[0] >= chance)
      const b = AURORA_COLOURS[above < 0 ? AURORA_COLOURS.length - 1 : above]
      const a = above < 1 ? b : AURORA_COLOURS[above - 1]
      const t = b === a ? 0 : (chance - a[0]) / (b[0] - a[0])
      for (let c = 0; c < 4; c++) image.data[(y * AURORA_SIZE + x) * 4 + c] = a[c + 1] + (b[c + 1] - a[c + 1]) * t
    }
  }
  context.putImageData(image, 0, 0)
  return canvas
}

function AuroraLayer({ opacity }: { opacity: number }) {
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    const read = () =>
      loadAurora(controller.signal).then(
        (grid) => {
          if (!controller.signal.aborted) setCanvas(paintAurora(grid))
        },
        () => {},
      )
    void read()
    const timer = setInterval(read, 5 * 60_000)
    return () => {
      controller.abort()
      clearInterval(timer)
    }
  }, [])
  return (
    <MapCanvasLayer canvas={canvas} revision={canvas} coordinates={WORLD} opacity={opacity} layerOrder={ORDER.raster} />
  )
}

/** Each town's temperature now, under its name. */
function TownTemperatures() {
  const { map, isLoaded } = useMap()
  const { resolvedTheme } = useTheme()
  const [data, setData] = useState(NOTHING)
  useEffect(() => {
    let active = true
    loadCityTemperatures().then(
      (cities) => {
        if (active)
          setData({
            type: 'FeatureCollection',
            features: cities.map((city) => ({
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [city.longitude, city.latitude] },
              properties: { text: `${city.name}\n${Math.round(city.current!.temperature!)}°`.replace('-', '−') },
            })),
          })
      },
      () => {},
    )
    return () => {
      active = false
    }
  }, [])
  const dark = resolvedTheme === 'dark'
  useTextLayer(map, isLoaded, 'trip-towns', ORDER.towns, data, (source) => ({
    id: 'trip-towns',
    type: 'symbol',
    source,
    layout: {
      'text-field': ['get', 'text'],
      'text-font': ['Noto Sans Bold'],
      'text-size': 11.5,
      'text-padding': 8,
    },
    paint: {
      'text-color': dark ? '#f8fafc' : '#0f172a',
      'text-halo-color': dark ? '#0b1220' : '#ffffff',
      'text-halo-width': 1.6,
    },
  }))
  return null
}

type SymbolLayer = Extract<import('maplibre-gl').LayerSpecification, { type: 'symbol' }>

/** A layer of names or icons in its place in the stack, its data followed in place; the toolkit has no text layer to share. */
export function useTextLayer(
  map: ReturnType<typeof useMap>['map'],
  isLoaded: boolean,
  id: string,
  order: number,
  data: GeoJSON.FeatureCollection,
  build: (source: string) => SymbolLayer,
  cluster?: { radius: number; maxZoom: number; properties?: Record<string, ExpressionSpecification> },
) {
  const latest = useRef({ data, build, cluster })
  useEffect(() => {
    latest.current = { data, build, cluster }
  })
  useEffect(() => {
    if (!map || !isLoaded) return
    const { data: first, build: make, cluster: clustered } = latest.current
    if (!map.getSource(id))
      map.addSource(id, {
        type: 'geojson',
        data: first,
        ...(clustered ? { cluster: true, clusterRadius: clustered.radius, clusterMaxZoom: clustered.maxZoom } : {}),
      })
    if (!map.getLayer(id)) map.addLayer(make(id))
    const leave = registerMapLayerOrder(map, [id], order)
    return () => {
      leave()
      try {
        if (map.getLayer(id)) map.removeLayer(id)
        if (map.getSource(id)) map.removeSource(id)
      } catch {
        // The map or its style went first.
      }
    }
  }, [map, isLoaded, id, order])
  useEffect(() => {
    if (map && isLoaded) (map.getSource(id) as GeoJSONSource | undefined)?.setData(data)
  }, [map, isLoaded, id, data])
}
