import { useEffect, useMemo } from 'react'
import type * as maplibregl from 'maplibre-gl'
import { useMap } from '@/components/ui/map'
import { floodlightFeatures, floodlightSpacing, LAMP_COLOR, type SkiHill } from './skiHill'

const SOURCE = 'ski-floodlights'
const GLOW = 'ski-floodlight-glow'
const HALO = 'ski-floodlight-halo'
/** Lit snow, and the lamp over it: the ride's own (`NIGHT_LAMP`), warm against a blue night. */
const LIT_SNOW = '#ffdcbc'
const LAMP_LIGHT = '#fff6e6'

/** A circle that keeps its size on the ground, given in degrees of longitude, up to zoom 17. */
const onGround = (degrees: number): maplibregl.ExpressionSpecification => {
  const px = (zoom: number) => (degrees / 360) * 512 * 2 ** zoom
  return ['interpolate', ['exponential', 2], ['zoom'], 9, px(9), 17, px(17)]
}

const byZoom = (near: number, far: number): maplibregl.ExpressionSpecification => [
  'interpolate',
  ['exponential', 1.6],
  ['zoom'],
  12.5,
  far,
  17,
  near,
]

/**
 * The lamp posts read off an air photo: small marks by day, and after dark lamps with their light round them. It says
 * where the posts stand and never that they are on. Mounted after `SkiMapLayers`, under its names.
 */
export function SkiFloodlights({ hill, dark }: { hill: SkiHill; dark: boolean }) {
  const { map, isLoaded } = useMap()
  const data = useMemo(() => floodlightFeatures(hill), [hill])
  // Each lamp's light reaches the next one's, so a lit run is lit all along.
  const reach = useMemo(() => floodlightSpacing(hill) * 0.95, [hill])

  useEffect(() => {
    if (!map || !isLoaded || !data.features.length) return
    map.addSource(SOURCE, { type: 'geojson', data })
    const under = map.getLayer('ski-area-name') ? 'ski-area-name' : undefined
    map.addLayer(
      { id: GLOW, type: 'circle', source: SOURCE, paint: { 'circle-radius': onGround(reach), 'circle-blur': 1 } },
      under,
    )
    map.addLayer(
      { id: HALO, type: 'circle', source: SOURCE, paint: { 'circle-radius': byZoom(20, 6), 'circle-blur': 0.9 } },
      under,
    )
    map.addLayer({ id: SOURCE, type: 'circle', source: SOURCE, paint: { 'circle-radius': byZoom(4.5, 1.4) } }, under)
    return () => {
      if (!map.getStyle()) return
      for (const id of [SOURCE, HALO, GLOW]) if (map.getLayer(id)) map.removeLayer(id)
      if (map.getSource(SOURCE)) map.removeSource(SOURCE)
    }
  }, [map, isLoaded, data, reach])

  useEffect(() => {
    if (!map || !isLoaded || !map.getLayer(SOURCE)) return
    const sure = (yes: number, probable: number): maplibregl.ExpressionSpecification => [
      'case',
      ['get', 'probable'],
      probable,
      yes,
    ]
    map.setPaintProperty(GLOW, 'circle-color', LIT_SNOW)
    map.setPaintProperty(GLOW, 'circle-opacity', dark ? sure(0.8, 0.5) : 0)
    map.setPaintProperty(HALO, 'circle-color', LAMP_LIGHT)
    map.setPaintProperty(HALO, 'circle-opacity', dark ? sure(0.9, 0.55) : 0)
    map.setPaintProperty(SOURCE, 'circle-color', dark ? '#ffffff' : LAMP_COLOR)
    map.setPaintProperty(SOURCE, 'circle-opacity', sure(1, 0.55))
    map.setPaintProperty(SOURCE, 'circle-stroke-color', '#26313f')
    map.setPaintProperty(SOURCE, 'circle-stroke-width', dark ? 0 : 1)
    map.setPaintProperty(SOURCE, 'circle-stroke-opacity', sure(1, 0.55))
  }, [map, isLoaded, data, dark])

  return null
}
