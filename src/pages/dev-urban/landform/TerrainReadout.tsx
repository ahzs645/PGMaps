import { useEffect, useState } from 'react'
import type { MapMouseEvent } from 'maplibre-gl'
import { pointInPolygon } from '@pgmaps/geo-toolkit/calculations'
import { useMap } from '@/components/ui/map'
import { MapMarkerDot } from '@/components/ui/map-panels'
import { MapTooltipCard } from '@/components/ui/map-tooltip-card'
import { formatMeasure } from '@/lib/format'
import type { LngLat } from '../types'
import { flowArea } from './drainage'
import type { Surface } from './sources'

type Cursor = { x: number; y: number; lng: number; lat: number }

/** Keep pointer updates local and read directly from the source, independent of map scale. */
export function TerrainReadout({
  site,
  surface,
  upstreamAt,
  analysisAt,
}: {
  site: GeoJSON.Polygon
  surface: Surface
  upstreamAt?: (position: LngLat) => number | null
  analysisAt?: (position: LngLat) => string
}) {
  const { map, isLoaded } = useMap()
  const [cursor, setCursor] = useState<Cursor>()
  useEffect(() => {
    if (!map || !isLoaded) return
    // Browsers may send mouseout immediately after a touch-generated click.
    // Keep that selection visible until a new hover, tap or camera movement.
    let pinned = false
    const inspect = ({ point, lngLat, type }: MapMouseEvent) => {
      pinned = type === 'click'
      if (!map.isMoving()) setCursor({ x: point.x, y: point.y, lng: lngLat.lng, lat: lngLat.lat })
    }
    const clear = () => setCursor(undefined)
    const leave = () => {
      if (!pinned) clear()
    }
    map.on('mousemove', inspect)
    map.on('click', inspect)
    map.on('mouseout', leave)
    map.on('movestart', clear)
    map.on('resize', clear)
    return () => {
      map.off('mousemove', inspect)
      map.off('click', inspect)
      map.off('mouseout', leave)
      map.off('movestart', clear)
      map.off('resize', clear)
    }
  }, [map, isLoaded])
  if (!isLoaded || !cursor || !pointInPolygon(site, cursor.lng, cursor.lat)) return null
  const { x, y, lng, lat } = cursor
  const value = surface.source.elevationAt(lng, lat)
  const area = upstreamAt?.([lng, lat])
  const offset = 42 + (upstreamAt ? 18 : 0) + (analysisAt ? 18 : 0)
  return (
    <>
      <MapMarkerDot
        aria-hidden="true"
        className="pointer-events-none absolute z-10 size-2.5 -translate-x-1/2 -translate-y-1/2"
        style={{ left: x, top: y }}
        color="#164e63"
      />
      <MapTooltipCard
        role="tooltip"
        aria-label="Terrain elevation"
        className="absolute z-10 -translate-x-1/2 whitespace-nowrap px-2 py-1 tabular-nums"
        style={{
          left: `clamp(5rem, ${x}px, calc(100% - 7.5rem))`,
          top: `clamp(calc(var(--map-mobile-toolbar-height, 0px) + 4rem), ${y < 140 ? y + 18 : y - offset}px, calc(100% - var(--map-mobile-sheet-visible-height, 0px) - 4rem))`,
        }}
      >
        {surface.kind === 'demo' ? 'Synthetic' : 'Elevation'} ·{' '}
        <strong>{formatMeasure(value, 'm', { fallback: 'No data' })}</strong>
        {analysisAt && <div>{analysisAt([lng, lat])}</div>}
        {upstreamAt && <div>Upstream · {area ? flowArea(area) : 'No data'}</div>}
      </MapTooltipCard>
    </>
  )
}
