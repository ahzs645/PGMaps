import { useEffect, useMemo, useRef } from 'react'
import { formatCompactCurrency } from '@/lib/format'
import { MapTableBridge, type MapTableController } from '@/components/map/useMapTable'
import { Map as PgMap, MapScaleBar, type MapRef } from '@/components/ui/map'
import { MapCircleLayer, MapFillLayer } from '@/components/ui/map-layers'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { interpolateStopColor, stopColor } from '@/lib/valueBands'
import { PG_CENTER, PG_DEFAULT_ZOOM } from '@/components/ui/map-styles'
import { VALUE_STOPS, YEAR_STOPS } from '../constants'
import type { Property, ColorMetric, BoundaryAggregate, BoundaryLevel } from '../types'
import { TRANSIT_REVIEW_POINTS, TRANSIT_REVIEW_STOPS, UNBC_REVIEW_AREA } from '../bylaws/transitEvidence'
import { SCHEDULE_J } from '../bylaws/publishedBoundaries'

type ColorScaleMode = 'stepped' | 'continuous'

interface BcAssessmentMapProps {
  properties: Property[]
  colorMetric: ColorMetric
  selectedProperty: Property | null
  highlightedOverlap?: Property['geometry'] | null
  showTransitStops: boolean
  unbcReviewParcels: GeoJSON.FeatureCollection
  showScheduleJ: boolean
  amendmentParcels: GeoJSON.FeatureCollection | null
  selectedBoundaryId: string | null
  boundaryLevel: BoundaryLevel
  boundaryData: GeoJSON.FeatureCollection | null
  boundaryAggregates: Map<string, BoundaryAggregate>
  colorScaleMode?: ColorScaleMode
  onPropertyClick: (property: Property) => void
  onBoundaryClick: (boundaryId: string) => void
  loading?: boolean
  table: MapTableController
}

const ZOOM = PG_DEFAULT_ZOOM

const EMPTY_FC: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }

function getAggregateValue(agg: BoundaryAggregate, metric: ColorMetric): number | null {
  switch (metric) {
    case 'totalAssessed':
      return agg.avgAssessed
    case 'totalLand':
      return agg.avgLand
    case 'totalBuilding':
      return agg.avgBuilding
    case 'yearBuilt':
      return agg.avgYearBuilt
  }
}

function getBoundaryLineStyle(level: BoundaryLevel): { lineWidth: number; selectionWidth: number } {
  switch (level) {
    case 'db':
      return { lineWidth: 0.45, selectionWidth: 1.6 }
    case 'da':
      return { lineWidth: 0.9, selectionWidth: 2.4 }
    case 'ct':
      return { lineWidth: 1.8, selectionWidth: 3.2 }
    default:
      return { lineWidth: 2.5, selectionWidth: 4 }
  }
}

export function BcAssessmentMap({
  properties,
  colorMetric,
  selectedProperty,
  highlightedOverlap,
  showTransitStops,
  unbcReviewParcels,
  showScheduleJ,
  amendmentParcels,
  selectedBoundaryId,
  boundaryLevel,
  boundaryData,
  boundaryAggregates,
  colorScaleMode = 'stepped',
  onPropertyClick,
  onBoundaryClick,
  loading = false,
  table,
}: BcAssessmentMapProps) {
  const mapRef = useRef<MapRef>(null)

  const showBoundaries = !!boundaryData && boundaryAggregates.size > 0

  const geojson = useMemo<GeoJSON.FeatureCollection>(() => {
    const getColor = colorScaleMode === 'continuous' ? interpolateStopColor : stopColor
    const features = properties.map((prop, idx) => {
      let color: string
      if (colorMetric === 'yearBuilt') {
        color = prop.yearBuilt ? getColor(YEAR_STOPS, prop.yearBuilt) : '#d4d4d4'
      } else {
        const value = prop[colorMetric]
        color = typeof value === 'number' ? getColor(VALUE_STOPS, value) : '#d4d4d4'
      }

      return {
        type: 'Feature' as const,
        id: idx,
        properties: {
          id: prop.id,
          idx,
          color,
        },
        geometry: prop.geometry,
      }
    })
    return { type: 'FeatureCollection', features }
  }, [properties, colorMetric, colorScaleMode])

  // Build a numeric index -> property lookup for click handling
  const indexToProperty = useRef(new globalThis.Map<number, Property>())
  useEffect(() => {
    const map = new globalThis.Map<number, Property>()
    properties.forEach((prop, idx) => {
      map.set(idx, prop)
    })
    indexToProperty.current = map
  }, [properties])

  // Build boundary choropleth GeoJSON — color each boundary by its aggregate value
  const boundaryGeojson = useMemo<GeoJSON.FeatureCollection>(() => {
    if (!boundaryData || boundaryAggregates.size === 0) return EMPTY_FC

    const stops = colorMetric === 'yearBuilt' ? YEAR_STOPS : VALUE_STOPS
    const getColor = colorScaleMode === 'continuous' ? interpolateStopColor : stopColor
    const features = boundaryData.features.map((feat, idx) => {
      const bid = String(feat.properties?.id ?? '')
      const agg = boundaryAggregates.get(bid)
      let color = '#d4d4d4'
      let label = ''

      if (agg) {
        const val = getAggregateValue(agg, colorMetric)
        if (val != null) {
          color = getColor(stops, val)
          label = colorMetric === 'yearBuilt' ? String(val) : formatCompactCurrency(val)
        }
      }

      return {
        type: 'Feature' as const,
        id: idx,
        properties: {
          id: bid,
          idx,
          color,
          label,
          count: agg?.count ?? 0,
        },
        geometry: feat.geometry,
      }
    })

    return { type: 'FeatureCollection', features }
  }, [boundaryData, boundaryAggregates, colorMetric, colorScaleMode])

  // Fly to selected property
  useEffect(() => {
    if (!selectedProperty || !mapRef.current) return
    mapRef.current.flyTo({
      center: [selectedProperty.longitude, selectedProperty.latitude],
      zoom: 16,
      duration: 800,
    })
  }, [selectedProperty])

  useEffect(() => {
    if (!showTransitStops) return
    const points = [
      ...UNBC_REVIEW_AREA.features[0].geometry.coordinates[0],
      ...TRANSIT_REVIEW_STOPS.map(({ coordinates }) => coordinates),
    ]
    const lng = points.map(([x]) => x)
    const lat = points.map(([, y]) => y)
    mapRef.current?.fitBounds(
      [
        [Math.min(...lng), Math.min(...lat)],
        [Math.max(...lng), Math.max(...lat)],
      ],
      { padding: 48, maxZoom: 14, duration: 650 },
    )
  }, [showTransitStops])

  // Find selected feature index (parcels)
  const selectedIdx = useMemo(() => {
    if (!selectedProperty) return null
    const idx = properties.findIndex((p) => p.id === selectedProperty.id)
    return idx >= 0 ? idx : null
  }, [properties, selectedProperty])

  const boundaryLineStyle = getBoundaryLineStyle(boundaryLevel)
  const bylawOverlap = useMemo<GeoJSON.FeatureCollection>(
    () =>
      highlightedOverlap
        ? {
            type: 'FeatureCollection',
            features: [{ type: 'Feature', properties: {}, geometry: highlightedOverlap }],
          }
        : EMPTY_FC,
    [highlightedOverlap],
  )

  return (
    <div className="h-full w-full">
      <PgMap ref={mapRef} center={PG_CENTER} zoom={ZOOM} loading={loading} deferResize={table.deferResize}>
        <MapTableBridge table={table} />
        <MapScaleBar position="bottom-left" className="max-md:hidden" />
        {/* Property parcels — hidden when boundary overlay is active */}
        <MapFillLayer
          data={geojson}
          fillColor={['get', 'color']}
          fillOpacity={0.65}
          lineColor={['get', 'color']}
          lineWidth={0.5}
          lineOpacity={0.4}
          idProperty="idx"
          selectedId={selectedIdx}
          selectionStyle="fill"
          selectionFillOpacity={0.9}
          visible={!showBoundaries}
          onFeatureClick={(id) => {
            const prop = indexToProperty.current.get(Number(id))
            if (prop) onPropertyClick(prop)
          }}
        />

        {/* Census boundary choropleth */}
        <MapFillLayer
          key={`assessment-boundaries-${boundaryLevel}`}
          data={boundaryGeojson}
          fillColor={['get', 'color']}
          fillOpacity={0.6}
          lineColor="#f97316"
          lineWidth={boundaryLineStyle.lineWidth}
          lineOpacity={0.9}
          idProperty="id"
          selectedId={selectedBoundaryId}
          selectionStyle="line"
          selectionColor="#ffffff"
          selectionWidth={boundaryLineStyle.selectionWidth}
          visible={showBoundaries}
          onFeatureClick={onBoundaryClick}
        />
        <MapFillLayer data={bylawOverlap} fillColor="#0e7490" fillOpacity={0.5} lineColor="#22d3ee" lineWidth={3} />
        {amendmentParcels && (
          <MapFillLayer
            data={amendmentParcels}
            fillColor={['case', ['get', 'precise'], '#7c3aed', '#d97706']}
            fillOpacity={0.25}
            lineColor={['case', ['get', 'precise'], '#6d28d9', '#b45309']}
            lineWidth={2}
          />
        )}
        {showScheduleJ && (
          <MapFillLayer data={SCHEDULE_J} fillColor="#0284c7" fillOpacity={0.18} lineColor="#0369a1" lineWidth={2} />
        )}
        {showTransitStops && (
          <>
            <MapFillLayer
              data={unbcReviewParcels}
              fillColor="#d97706"
              fillOpacity={0.07}
              lineColor="#b45309"
              lineWidth={2}
            />
            <MapFillLayer
              data={UNBC_REVIEW_AREA}
              fillColor="#f59e0b"
              fillOpacity={0.15}
              lineColor="#b45309"
              lineWidth={2}
            />
          </>
        )}
        {showTransitStops && (
          <MapCircleLayer
            data={TRANSIT_REVIEW_POINTS}
            color={['case', ['get', 'terminalReview'], '#b45309', '#475569']}
            radius={7}
            pickPriority={1}
            hoverHtml={({ id }) => {
              const stop = TRANSIT_REVIEW_STOPS.find((point) => point.id === id)
              return stop
                ? mapTooltipHtml({
                    title: stop.name,
                    subtitle: `Route ${stop.route} · six-unit transit screen`,
                    rows: [['Weekday / Saturday / Sunday departures', stop.departures.join(' / ')]],
                    footer: stop.terminalReview ? 'Terminal schedule reviewed' : 'Below the frequency threshold',
                  })
                : null
            }}
          />
        )}
      </PgMap>
    </div>
  )
}
