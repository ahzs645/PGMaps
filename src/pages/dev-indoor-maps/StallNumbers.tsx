import { useEffect, useMemo } from 'react'
import { useMap } from '@/components/ui/map'
import { registerMapLayerOrder } from '@/components/ui/map-layer-order'
import { addSymbolImage } from '@/lib/mapSheet/mapSymbols'
import type { Point } from '@/lib/mapSheet/drawOps'
import { useRead } from '@/lib/state/web/hooks'
import type { CampusMark } from './campusMarks'
import { siteToMap } from './campusSite'
import { lotAt, stallsOf } from './parkingStalls'
import { campusSiteAtom } from './state/web'

const ID = 'stall-numbers'
/** From here a stall is wide enough for its number. */
const NUMBER_ZOOM = 18

function useStalls(at: Point) {
  const { data: site } = useRead(campusSiteAtom)
  const [lng, lat] = at
  return useMemo(() => {
    const lot = site && lotAt(site, [lng, lat])
    return lot && stallsOf(lot).map((stall) => siteToMap(site, stall))
  }, [site, lng, lat])
}

/** "471 stalls", or what the kind of place is called until the lots are read. */
export function StallCount({ mark, otherwise }: { mark: CampusMark; otherwise: string }) {
  const stalls = useStalls(mark.at)
  return stalls ? stalls.length + ' stalls' : otherwise
}

function picture(number: number) {
  const [width, height, scale] = [26, 14, 3]
  const canvas = document.createElement('canvas')
  canvas.width = width * scale
  canvas.height = height * scale
  const context = canvas.getContext('2d')!
  context.scale(scale, scale)
  context.font = '600 11px system-ui, sans-serif'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  // Readable over asphalt, grass and photos in either appearance.
  context.lineWidth = 3
  context.lineJoin = 'round'
  context.strokeStyle = '#ffffff'
  context.strokeText(String(number), width / 2, height / 2 + 0.5)
  context.fillStyle = '#1f3a4d'
  context.fillText(String(number), width / 2, height / 2 + 0.5)
  return { image: context.getImageData(0, 0, canvas.width, canvas.height), pixelRatio: scale }
}

/** Every stall of the chosen lot with its number, so that a lot can be counted on the map. */
export function StallNumbers({ at }: { at: Point }) {
  const { map, isLoaded } = useMap()
  const stalls = useStalls(at)
  useEffect(() => {
    if (!map || !isLoaded || !stalls) return
    const add = ({ id }: { id: string }) => {
      if (id.startsWith(ID + ':') && !map.hasImage(id))
        addSymbolImage(map, { id, ...picture(Number(id.slice(ID.length + 1))) })
    }
    for (const i of stalls.keys()) add({ id: ID + ':' + (i + 1) })
    // Another basemap drops them, and asks for them again.
    map.on('styleimagemissing', add)
    map.addSource(ID, {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: stalls.map((point, i) => ({
          type: 'Feature',
          properties: { image: ID + ':' + (i + 1) },
          geometry: { type: 'Point', coordinates: point },
        })),
      },
    })
    map.addLayer({
      id: ID,
      type: 'symbol',
      source: ID,
      layout: {
        'icon-image': ['get', 'image'],
        'icon-size': ['interpolate', ['linear'], ['zoom'], NUMBER_ZOOM, 0.7, 20, 1.2],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
      // Not the layer's smallest zoom: on a tilted map that leaves out the far end of the lot.
      paint: { 'icon-opacity': ['step', ['zoom'], 0, NUMBER_ZOOM, 1] },
    })
    const unregister = registerMapLayerOrder(map, [ID], 24)
    return () => {
      unregister()
      map.off('styleimagemissing', add)
      if (!map.getStyle()) return
      if (map.getLayer(ID)) map.removeLayer(ID)
      if (map.getSource(ID)) map.removeSource(ID)
      for (const i of stalls.keys()) if (map.hasImage(ID + ':' + (i + 1))) map.removeImage(ID + ':' + (i + 1))
    }
  }, [map, isLoaded, stalls])
  return null
}
