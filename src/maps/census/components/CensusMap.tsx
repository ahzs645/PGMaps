import { areaOpacity } from '@/lib/mapApps/explorer'
import type { censusLegend } from '@/lib/mapApps/censusLegend'
import { useEffect, useMemo, useRef } from 'react'
import { MapTableBridge, type MapTableController } from '@/components/map/useMapTable'
import { Map as PgMap, MapScaleBar, type MapRef } from '@/components/ui/map'
import { MapFillLayer } from '@/components/ui/map-layers'
import { useMapViewUrlState } from '@/components/ui/map-url-state'
import { PG_CENTER } from '@/components/ui/map-styles'
import type { CensusBounds, CensusUnit } from '../types'

interface CensusMapProps {
  units: CensusUnit[]
  scale: { values: Array<number | null> } & ReturnType<typeof censusLegend>
  selectedUnitId: string | null
  bounds: CensusBounds | null
  onUnitClick: (id: string) => void
  loading?: boolean
  table: MapTableController
}

const ZOOM = 10

export function CensusMap({
  units,
  scale,
  selectedUnitId,
  bounds,
  onUnitClick,
  loading = false,
  table,
}: CensusMapProps) {
  const mapRef = useRef<MapRef>(null)
  const lastBoundsKeyRef = useRef<string | null>(null)

  // Persist the map view (center/zoom) in the URL so it's bookmarkable. Reads
  // the initial view once; writes moves back via react-router setSearchParams.
  const { initialView, hasUrlView, onViewportChange } = useMapViewUrlState({
    defaultView: { center: PG_CENTER, zoom: ZOOM },
  })
  // A URL-restored view should survive the initial fit-to-extent.
  const skipInitialAutoFitRef = useRef(hasUrlView)

  const featureCollection = useMemo<GeoJSON.FeatureCollection<GeoJSON.Geometry, GeoJSON.GeoJsonProperties>>(() => {
    return {
      type: 'FeatureCollection',
      features: units.map((unit, i) => {
        const value = scale.values[i]
        return {
          type: 'Feature',
          geometry: unit.geometry,
          properties: {
            id: unit.id,
            metricValue: value,
            color: scale.color(value),
          },
        }
      }),
    }
  }, [scale, units])

  const selectedFeatures = useMemo(() => {
    if (!selectedUnitId) return []
    return units.filter((unit) => unit.id === selectedUnitId)
  }, [selectedUnitId, units])

  const boundsKey = useMemo(() => {
    if (!bounds) return null
    return [bounds.minLng, bounds.minLat, bounds.maxLng, bounds.maxLat].join('|')
  }, [bounds])

  useEffect(() => {
    if (!bounds || !boundsKey || !mapRef.current) return
    if (lastBoundsKeyRef.current === boundsKey) return

    // Honour a bookmarked view on first load instead of fitting the full extent;
    // record the key so later level/bounds changes still auto-fit.
    if (skipInitialAutoFitRef.current) {
      skipInitialAutoFitRef.current = false
      lastBoundsKeyRef.current = boundsKey
      return
    }

    mapRef.current.fitBounds(
      [
        [bounds.minLng, bounds.minLat],
        [bounds.maxLng, bounds.maxLat],
      ],
      {
        padding: 32,
        duration: 700,
      },
    )
    lastBoundsKeyRef.current = boundsKey
  }, [bounds, boundsKey])

  useEffect(() => {
    if (!selectedFeatures.length || !mapRef.current) return

    let minLng = Infinity
    let minLat = Infinity
    let maxLng = -Infinity
    let maxLat = -Infinity

    const scanRing = (ring: number[][]) => {
      ring.forEach(([lng, lat]) => {
        if (lng < minLng) minLng = lng
        if (lng > maxLng) maxLng = lng
        if (lat < minLat) minLat = lat
        if (lat > maxLat) maxLat = lat
      })
    }

    selectedFeatures.forEach((area) => {
      if (area.geometry.type === 'Polygon') {
        area.geometry.coordinates.forEach((ring) => scanRing(ring))
      } else {
        area.geometry.coordinates.forEach((polygon) => {
          polygon.forEach((ring) => scanRing(ring))
        })
      }
    })

    if (Number.isFinite(minLng) && Number.isFinite(minLat) && Number.isFinite(maxLng) && Number.isFinite(maxLat)) {
      mapRef.current.fitBounds(
        [
          [minLng, minLat],
          [maxLng, maxLat],
        ],
        {
          padding: 80,
          duration: 500,
        },
      )
    }
  }, [selectedFeatures])

  return (
    <div className="h-full w-full">
      <PgMap
        ref={mapRef}
        center={initialView.center}
        zoom={initialView.zoom}
        loading={loading}
        onViewportChange={onViewportChange}
        deferResize={table.deferResize}
      >
        <MapTableBridge table={table} />
        <MapScaleBar position="bottom-left" />
        <MapFillLayer
          data={featureCollection}
          fillColor={['coalesce', ['get', 'color'], '#475569']}
          fillOpacity={areaOpacity.census}
          lineColor="#0f172a"
          lineWidth={0.6}
          lineOpacity={0.55}
          selectedId={selectedUnitId}
          onFeatureClick={onUnitClick}
        />
      </PgMap>
    </div>
  )
}
