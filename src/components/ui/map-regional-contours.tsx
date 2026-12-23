import { useEffect, useRef } from 'react'
import * as maplibregl from 'maplibre-gl'
import { useMap } from '@/components/ui/map'
import { TERRAIN_ATTRIBUTION, TERRARIUM_TILE_URL } from '@/lib/forestry/terrain/terrain'

/**
 * Context contours over a whole map, traced in a worker from the same regional DEM tiles as the
 * context relief (`RegionalReliefLayer`). They are drawn only: nothing reads ground from these.
 */
export const REGIONAL_CONTOUR_SOURCE = 'regional-contours'
export const REGIONAL_CONTOUR_LAYERS = ['regional-contours-minor', 'regional-contours-major'] as const
const HEIGHTS = 'regional-contours-heights'
/** The heights of the lines between, once there is room for them. */
const BETWEEN = 'regional-contours-between'
/** The source is no finer than z12 (about 22 m cells here), so no line closer than 10 m. */
export const REGIONAL_CONTOUR_THRESHOLDS: Record<number, [number, number]> = {
  9: [100, 500],
  11: [50, 250],
  12: [20, 100],
  13: [10, 50],
}
const REGIONAL_DEM_MAX_ZOOM = 12
const REGIONAL_CONTOUR_MIN_ZOOM = 9
const REGIONAL_CONTOUR_MAX_ZOOM = 15

/** Lighter than a road design's own terrain contours (`CONTOUR_PAINT`), so the detailed area still reads as such. */
const PAINT = {
  light: { color: '#57534e', minor: 0.22, major: 0.38, halo: '#fafaf9' },
  dark: { color: '#d6d3d1', minor: 0.16, major: 0.28, halo: '#1c1917' },
  imagery: { color: '#f5f5f4', minor: 0.22, major: 0.38, halo: '#1c1917' },
} as const
/** Where these are the map's own contours, not the setting of a finer terrain. */
const OWN_PAINT = {
  light: { ...PAINT.light, minor: 0.4, major: 0.7 },
  dark: { ...PAINT.dark, minor: 0.35, major: 0.6 },
  imagery: { ...PAINT.imagery, minor: 0.5, major: 0.85 },
} as const
const heightPaint = ({ color, halo }: { color: string; halo: string }) => ({
  'text-color': color,
  'text-halo-color': halo,
  'text-halo-width': 1.2,
})

let contourTiles: Promise<string> | null = null
/** One DEM source and protocol for the app: MapLibre's protocols are global. */
function regionalContourTiles(): Promise<string> {
  contourTiles ??= import('maplibre-contour').then(({ default: mlcontour }) => {
    const source = new mlcontour.DemSource({
      url: TERRARIUM_TILE_URL,
      encoding: 'terrarium',
      maxzoom: REGIONAL_DEM_MAX_ZOOM,
      worker: true,
      id: 'pgmaps-regional-dem',
    })
    source.setupMaplibre(maplibregl)
    return source.contourProtocolUrl({ thresholds: REGIONAL_CONTOUR_THRESHOLDS, contourLayer: 'contours' })
  })
  return contourTiles
}

export function RegionalContourLayer({
  visible,
  dark,
  imagery,
  under,
  heights = false,
}: {
  visible: boolean
  dark: boolean
  imagery: boolean
  /** A layer of the page's own to draw below while it is there, such as a finer terrain. Else below the labels. */
  under?: string
  /** Draws them as the map's own contours: stronger, with the height on the heavier lines. */
  heights?: boolean
}) {
  const { map, isLoaded } = useMap()
  const paint = (heights ? OWN_PAINT : PAINT)[imagery ? 'imagery' : dark ? 'dark' : 'light']
  // The layers arrive after the protocol's import, so they take the paint current then.
  const latestPaint = useRef(paint)
  useEffect(() => {
    latestPaint.current = paint
  }, [paint])

  useEffect(() => {
    if (!map || !isLoaded || !visible) return
    let cancelled = false
    void regionalContourTiles().then((tiles) => {
      if (cancelled || !map.getStyle()) return
      if (!map.getSource(REGIONAL_CONTOUR_SOURCE))
        map.addSource(REGIONAL_CONTOUR_SOURCE, {
          type: 'vector',
          tiles: [tiles],
          minzoom: REGIONAL_CONTOUR_MIN_ZOOM,
          maxzoom: REGIONAL_CONTOUR_MAX_ZOOM,
          attribution: TERRAIN_ATTRIBUTION,
        })
      const beforeId =
        under && map.getLayer(under) ? under : map.getStyle().layers?.find((layer) => layer.type === 'symbol')?.id
      REGIONAL_CONTOUR_LAYERS.forEach((id, major) => {
        if (map.getLayer(id)) return
        map.addLayer(
          {
            id,
            type: 'line',
            source: REGIONAL_CONTOUR_SOURCE,
            'source-layer': 'contours',
            minzoom: REGIONAL_CONTOUR_MIN_ZOOM,
            filter: major ? ['>', ['get', 'level'], 0] : ['==', ['get', 'level'], 0],
            layout: { 'line-join': 'round' },
            paint: {
              // Up close few lines cross the map, so the map's own are drawn thick enough to follow.
              'line-width': heights
                ? ['interpolate', ['linear'], ['zoom'], 12, major ? 0.9 : 0.5, 15, major ? 1.8 : 1.1]
                : major
                  ? 0.9
                  : 0.5,
              'line-color': latestPaint.current.color,
              'line-opacity': major ? latestPaint.current.major : latestPaint.current.minor,
            },
          },
          beforeId,
        )
      })
      for (const id of heights ? [HEIGHTS, BETWEEN] : [])
        if (!map.getLayer(id))
          map.addLayer({
            id,
            type: 'symbol',
            source: REGIONAL_CONTOUR_SOURCE,
            'source-layer': 'contours',
            minzoom: id === HEIGHTS ? 12 : 14,
            filter: [id === HEIGHTS ? '>' : '==', ['get', 'level'], 0],
            layout: {
              'symbol-placement': 'line',
              'symbol-spacing': 300,
              'text-field': ['concat', ['to-string', ['get', 'ele']], ' m'],
              'text-font': ['Montserrat Medium', 'Open Sans Regular', 'Noto Sans Regular', 'Noto Sans CJK JP Regular'],
              'text-size': ['interpolate', ['linear'], ['zoom'], 12, 10, 15, 12],
            },
            paint: heightPaint(latestPaint.current),
          })
    })
    return () => {
      cancelled = true
      if (!map.getStyle()) return
      for (const id of [...REGIONAL_CONTOUR_LAYERS, HEIGHTS, BETWEEN]) if (map.getLayer(id)) map.removeLayer(id)
      if (map.getSource(REGIONAL_CONTOUR_SOURCE)) map.removeSource(REGIONAL_CONTOUR_SOURCE)
    }
  }, [map, isLoaded, visible, under, heights])

  useEffect(() => {
    if (!map || !isLoaded || !visible) return
    REGIONAL_CONTOUR_LAYERS.forEach((id, major) => {
      if (!map.getLayer(id)) return
      map.setPaintProperty(id, 'line-color', paint.color)
      map.setPaintProperty(id, 'line-opacity', major ? paint.major : paint.minor)
    })
    for (const id of [HEIGHTS, BETWEEN])
      if (map.getLayer(id))
        for (const [name, value] of Object.entries(heightPaint(paint)) as [
          keyof ReturnType<typeof heightPaint>,
          string,
        ][])
          map.setPaintProperty(id, name, value)
  }, [map, isLoaded, visible, paint])

  return null
}
