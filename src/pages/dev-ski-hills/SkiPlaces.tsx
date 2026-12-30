import { useEffect, useMemo } from 'react'
import type * as maplibregl from 'maplibre-gl'
import { useMap } from '@/components/ui/map'
import { addSymbolImage } from '@/lib/mapSheet/mapSymbols'
import { drawing, IMAGE_RATIO } from './mapSigns'
import { placeFeatures, type SkiHill } from './skiHill'
import { NAME_SIZE } from './trailPaint'

const SOURCE = 'ski-places'
const PEAK = 'ski-peak'
const FONT = ['Montserrat SemiBold', 'Open Sans Bold', 'Noto Sans Regular', 'Noto Sans CJK JP Regular']

const summit = () =>
  drawing(14, 12, (ctx) => {
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(7, 1.8)
    ctx.lineTo(12.2, 10.4)
    ctx.lineTo(1.8, 10.4)
    ctx.closePath()
    ctx.fillStyle = '#26313f'
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 1.6
    ctx.stroke()
    ctx.fill()
  })

/**
 * The names of the peaks, each with its height where the map gives one, and on the painted trail map the towns round the
 * hill. Mounted after `SkiMapLayers`, under its names, which come first where there is no room for both.
 */
export function SkiPlaces({ hill, onPicture, dark }: { hill: SkiHill; onPicture: boolean; dark: boolean }) {
  const { map, isLoaded } = useMap()
  const data = useMemo(() => placeFeatures(hill, onPicture), [hill, onPicture])

  useEffect(() => {
    if (!map || !isLoaded || !data.features.length) return
    if (!map.hasImage(PEAK)) {
      const canvas = summit()
      const image = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height)
      if (image) addSymbolImage(map, { id: PEAK, image, pixelRatio: IMAGE_RATIO })
    }
    map.addSource(SOURCE, { type: 'geojson', data })
    const peak: maplibregl.ExpressionSpecification = ['==', ['get', 'kind'], 'peak']
    map.addLayer(
      {
        id: SOURCE,
        type: 'symbol',
        source: SOURCE,
        layout: {
          'icon-image': ['case', peak, PEAK, ''],
          'icon-anchor': 'bottom',
          'text-field': ['get', 'label'],
          'text-font': FONT,
          'text-size': NAME_SIZE,
          'text-max-width': 9,
          'text-anchor': 'bottom',
          'text-offset': ['case', peak, ['literal', [0, -1.1]], ['literal', [0, 0]]],
        },
      },
      map.getLayer('ski-area-name') ? 'ski-area-name' : undefined,
    )
    return () => {
      if (!map.getStyle()) return
      if (map.getLayer(SOURCE)) map.removeLayer(SOURCE)
      if (map.getSource(SOURCE)) map.removeSource(SOURCE)
    }
  }, [map, isLoaded, data])

  useEffect(() => {
    if (!map || !isLoaded || !map.getLayer(SOURCE)) return
    map.setPaintProperty(SOURCE, 'text-color', dark ? '#e6edf9' : '#26313f')
    map.setPaintProperty(SOURCE, 'text-halo-color', dark ? '#141d2e' : '#fff')
    map.setPaintProperty(SOURCE, 'text-halo-width', 1.8)
  }, [map, isLoaded, data, dark])

  return null
}
