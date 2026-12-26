import { useMemo, useState } from 'react'
import {
  buildLitterHexes,
  hexFillColor,
  hexLineOpacityForZoom,
  hexOpacityForZoom,
  hexSizeForZoom,
} from '@/maps/pgdata/litterHex'
import type { TabCamera } from '../components/FieldMap'
import type { LitterPlace } from './litter'
import { cityView } from '@/lib/mapApps/controls'

/** Every step in the hexagons' size and strength falls on a half zoom, so nothing redraws between them. */
const step = (zoom: number) => Math.min(17, Math.max(9.5, Math.floor(zoom * 2) / 2))

/** The web's hexagons over the reports on show. They are rebuilt only when a zoom changes their size. */
export function useLitterHexes(places: readonly LitterPlace[] | undefined) {
  const [zoom, setZoom] = useState(step(cityView.z))
  const size = hexSizeForZoom(zoom)
  const hexes = useMemo(() => {
    if (!places) return
    const points = places.flatMap(({ geometry, litter }) =>
      litter && geometry?.type === 'Point' ? [{ geometry, properties: litter.properties }] : [],
    )
    const data = buildLitterHexes(points, size)
    return { data, fill: hexFillColor(data) }
  }, [places, size])
  const opacity = hexOpacityForZoom(zoom)
  const lineOpacity = hexLineOpacityForZoom(zoom)
  return {
    move: (camera: Pick<TabCamera, 'z'>) => setZoom(step(camera.z)),
    layer: useMemo(() => (hexes ? { ...hexes, opacity, lineOpacity } : undefined), [hexes, opacity, lineOpacity]),
  }
}
