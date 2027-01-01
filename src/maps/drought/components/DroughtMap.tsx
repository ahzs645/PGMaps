import { useEffect, useMemo, useRef } from 'react'
import { MapTableBridge, type MapTableController } from '@/components/map/useMapTable'
import { Map as PgMap, type MapRef } from '@/components/ui/map'
import { MapFillLayer } from '@/components/ui/map-layers'
import { isMobileViewport } from '@/hooks/useIsMobile'
import { DROUGHT_BC_CENTER, droughtPaint } from '../constants'
import type { DroughtFeatureCollection } from '../types'

interface DroughtMapProps {
  data: DroughtFeatureCollection
  selectedId: string | null
  onFeatureClick: (id: string) => void
  loading?: boolean
  table: MapTableController
}

const DROUGHT_FILL_COLOR = ['coalesce', ['get', 'droughtColor'], droughtPaint.noLevelColor]
const DROUGHT_LINE_COLOR = [
  'case',
  ['==', ['get', 'droughtLevel'], null],
  droughtPaint.noLevelLine,
  droughtPaint.lineColor,
]
const DROUGHT_MOBILE_CENTER: [number, number] = [-125.4, 53.8]

export function DroughtMap({ data, selectedId, onFeatureClick, loading = false, table }: DroughtMapProps) {
  const mapRef = useRef<MapRef>(null)
  const featureCount = data.features.length

  useEffect(() => {
    const map = mapRef.current
    if (!map || featureCount === 0) return
    if (isMobileViewport()) {
      map.jumpTo({ center: DROUGHT_MOBILE_CENTER, zoom: 4.75 })
      return
    }
    map.fitBounds(
      [
        [-139.2, 48.2],
        [-113.8, 60.1],
      ],
      { padding: 36, duration: 0 },
    )
  }, [featureCount])

  const mapData = useMemo(
    () => ({
      ...data,
      features: data.features.map((feature) => ({
        ...feature,
        properties: {
          ...feature.properties,
          id: String(feature.id ?? feature.properties.sourceObjectId),
        },
      })),
    }),
    [data],
  )

  return (
    <PgMap ref={mapRef} center={DROUGHT_BC_CENTER} zoom={4.3} loading={loading} deferResize={table.deferResize}>
      <MapTableBridge table={table} />
      <MapFillLayer
        data={mapData}
        fillColor={DROUGHT_FILL_COLOR}
        fillOpacity={droughtPaint.fillOpacity}
        lineColor={DROUGHT_LINE_COLOR}
        lineOpacity={droughtPaint.lineOpacity}
        lineWidth={droughtPaint.lineWidth}
        idProperty="id"
        selectedId={selectedId}
        selectionColor="#111827"
        selectionWidth={2.5}
        onFeatureClick={onFeatureClick}
      />
    </PgMap>
  )
}
