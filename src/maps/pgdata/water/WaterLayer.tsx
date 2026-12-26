import { useMemo } from 'react'
import { MapMarker, MapPopup, MarkerContent } from '@/components/ui/map'
import { CategoryClusterLayer } from '@/components/map/CategoryClusterLayer'
import { DensityLayer } from '@/components/map/DensityLayer'
import { MapFillLayer } from '@/components/ui/map-layers'
import { ResponsiveFeatureDetail } from '@/components/ui/mobile-feature-card'
import { WATER_HAZARD_DOT_COLORS, WATER_POINT_COLORS } from './constants'
import { waterDensity, waterWeightStops } from './density'
import { getWaterPointCategory } from './utils'
import { mostSevereNoticeKind, noticeKindColor, WATER_NOTICE_KINDS } from './noticeKinds'
import { MobileWaterFacilityFeatureCard, WaterFacilityPopupCard } from './WaterFacilityCards'
import type { WaterFacilityFeatureProperties, WaterPointCategory } from './types'
import type { WaterState } from './useWaterData'

/** Every colour a facility can take: its hazard rating, its notice or its samples. */
const facilityColors = [
  ...Object.values(WATER_HAZARD_DOT_COLORS),
  ...WATER_NOTICE_KINDS.map(({ color }) => color),
  ...Object.values(WATER_POINT_COLORS),
]
const describeFacility = ({ properties }: { properties: WaterFacilityFeatureProperties }) => ({
  id: properties.id,
  color: properties.pointColor,
  title: properties.name,
  subtitle: properties.category === 'facility' ? `Hazard rating: ${properties.hazardRating}` : undefined,
})

function getLayerPointCategory(water: WaterState): WaterPointCategory {
  if (water.layerMode === 'samples') return 'samples'
  if (water.layerMode === 'notices') return 'notice'
  return 'facility'
}

export function WaterLayer({ water }: { water: WaterState }) {
  const activePointCategory = getLayerPointCategory(water)
  const points = useMemo(
    () =>
      water.visiblePointCategories.includes(activePointCategory)
        ? water.facilityPointData.features.filter(({ properties }) => properties.category === activePointCategory)
        : [],
    [activePointCategory, water.facilityPointData, water.visiblePointCategories],
  )

  const boundaryFillColor = useMemo(
    () => [
      'interpolate',
      ['linear'],
      ['coalesce', ['to-number', ['get', 'metricValue']], 0],
      0,
      '#e0f2fe',
      water.boundaryMaxValue * 0.5,
      '#38bdf8',
      water.boundaryMaxValue,
      '#0369a1',
    ],
    [water.boundaryMaxValue],
  )

  return (
    <>
      {water.showBoundaries && water.boundaryData.features.length > 0 && (
        <MapFillLayer
          key={`water-boundaries-${water.boundaryMetric}-${water.boundaryMaxValue}`}
          data={water.boundaryData}
          fillColor={boundaryFillColor}
          fillOpacity={0.22}
          lineColor="#0284c7"
          lineWidth={0.8}
          lineOpacity={0.55}
          idProperty="boundaryId"
          selectedId={water.selectedBoundaryId}
          selectionColor="#0f172a"
          selectionWidth={2}
          onFeatureClick={(id) => water.setSelectedBoundaryId(water.selectedBoundaryId === id ? null : id)}
          visible
        />
      )}
      {water.showHeatmap && (
        <DensityLayer data={water.heatmapData} density={waterDensity} weightStops={waterWeightStops} />
      )}
      {water.showPoints && points.length > 0 && (
        <CategoryClusterLayer
          data={points}
          colors={facilityColors}
          describe={describeFacility}
          onPointClick={(id) => water.setSelectedFacilityId(water.selectedFacilityId === id ? null : id)}
        />
      )}
      {water.selectedFacility?.latitude != null && water.selectedFacility.longitude != null && (
        <>
          <MapMarker
            longitude={water.selectedFacility.longitude}
            latitude={water.selectedFacility.latitude}
            onClick={() => water.setSelectedFacilityId(null)}
          >
            <MarkerContent>
              <div
                className="h-5 w-5 rounded-full border-2 border-white shadow-lg ring-2 ring-sky-500 ring-offset-2"
                style={{
                  backgroundColor:
                    water.layerMode === 'facilities'
                      ? (WATER_HAZARD_DOT_COLORS[water.selectedFacility.hazardRating || 'Unknown'] ??
                        WATER_HAZARD_DOT_COLORS.Unknown)
                      : water.layerMode === 'notices' && water.selectedFacilityNotices.length > 0
                        ? noticeKindColor(
                            mostSevereNoticeKind(water.selectedFacilityNotices.map((notice) => notice.kind)) ?? 'other',
                          )
                        : WATER_POINT_COLORS[getWaterPointCategory(water.layerMode)],
                }}
              />
            </MarkerContent>
          </MapMarker>
          <ResponsiveFeatureDetail
            popup={
              <MapPopup
                key={water.selectedFacility.id}
                longitude={water.selectedFacility.longitude}
                latitude={water.selectedFacility.latitude}
                closeButton
                onClose={() => water.setSelectedFacilityId(null)}
                className="max-w-xs"
              >
                <WaterFacilityPopupCard
                  facility={water.selectedFacility}
                  notices={water.layerMode === 'notices' ? water.selectedFacilityNotices : undefined}
                  onOpenReport={() => water.setShowSelectedFacilityReport(true)}
                />
              </MapPopup>
            }
            card={
              <MobileWaterFacilityFeatureCard
                facility={water.selectedFacility}
                notices={water.layerMode === 'notices' ? water.selectedFacilityNotices : undefined}
                onClose={() => water.setSelectedFacilityId(null)}
                onOpenReport={() => water.setShowSelectedFacilityReport(true)}
              />
            }
          />
        </>
      )}
    </>
  )
}
