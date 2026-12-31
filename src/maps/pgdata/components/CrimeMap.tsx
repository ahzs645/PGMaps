import { crimeWeight, crimeDensity } from '../crimeData'
import { useMemo } from 'react'
import { MapMarker, MapPopup, MapScaleBar, MarkerContent } from '@/components/ui/map'
import { useFlyToSelection } from '@/components/ui/map-fly-to'
import { CategoryClusterLayer } from '@/components/map/CategoryClusterLayer'
import { DensityLayer } from '@/components/map/DensityLayer'
import { KeyValueRows } from '@/components/ui/map-panels'
import { MobileFeatureCard, ResponsiveFeatureDetail } from '@/components/ui/mobile-feature-card'
import { SharedMap } from '@/components/ui/persistent-map'
import { formatDate } from '@/lib/format'
import { getCrimeCategory, getCrimeCategoryColor, CRIME_CATEGORY_COLORS } from '../constants'
import type { CrimeIncident } from '../types'
import { MapTableBridge, type MapTableController } from '@/components/map/useMapTable'
import { formatCrimeTime } from './CrimeTable'

interface CrimeMapProps {
  incidents: CrimeIncident[]
  selectedIncident: CrimeIncident | null
  showHeatmap: boolean
  onIncidentClick: (incident: CrimeIncident) => void
  onIncidentClear: () => void
  showCrimeLayer: boolean
  loading?: boolean
  table: MapTableController
}

const categoryColors = Object.values(CRIME_CATEGORY_COLORS)
const describeIncident = ({ properties: incident }: { properties: CrimeIncident }) => ({
  id: incident.id,
  color: getCrimeCategoryColor(incident.crimeType),
  title: incident.crimeType,
  subtitle: [formatDate(incident.date), incident.address].filter(Boolean).join(' · '),
})

function CrimeHeatmapLayer({ incidents }: { incidents: CrimeIncident[] }) {
  const heatmapWeight = crimeWeight(incidents.length)
  const geojson = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point>>(
    () => ({
      type: 'FeatureCollection',
      features: incidents.map((inc) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [inc.longitude, inc.latitude] },
        properties: { weight: heatmapWeight },
      })),
    }),
    [incidents, heatmapWeight],
  )

  return <DensityLayer data={geojson} density={crimeDensity} />
}

export function CrimeMap({
  incidents,
  selectedIncident,
  showHeatmap,
  onIncidentClick,
  onIncidentClear,
  showCrimeLayer,
  loading = false,
  table,
}: CrimeMapProps) {
  const incidentById = useMemo(() => {
    const map = new Map<number, CrimeIncident>()
    incidents.forEach((inc) => map.set(inc.id, inc))
    return map
  }, [incidents])

  const points = useMemo(
    () =>
      incidents.map(
        (incident): GeoJSON.Feature<GeoJSON.Point, CrimeIncident> => ({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [incident.longitude, incident.latitude] },
          properties: incident,
        }),
      ),
    [incidents],
  )

  useFlyToSelection(selectedIncident, { zoom: 15 })

  return (
    <div className="h-full w-full">
      <SharedMap loading={loading} loadingLabel="Loading crime map data">
        <MapTableBridge table={table} />
        <MapScaleBar position="bottom-left" className="max-md:hidden" />

        {/* Crime cluster layers */}
        {showCrimeLayer && !showHeatmap && (
          <CategoryClusterLayer
            data={points}
            colors={categoryColors}
            describe={describeIncident}
            onPointClick={(id) => {
              const incident = incidentById.get(Number(id))
              if (selectedIncident && String(selectedIncident.id) === id) onIncidentClear()
              else if (incident) onIncidentClick(incident)
            }}
          />
        )}

        {showCrimeLayer && showHeatmap && <CrimeHeatmapLayer incidents={incidents} />}

        {/* Selected crime incident */}
        {selectedIncident && (
          <>
            <MapMarker
              longitude={selectedIncident.longitude}
              latitude={selectedIncident.latitude}
              onClick={onIncidentClear}
            >
              <MarkerContent>
                <div
                  className="h-5 w-5 rounded-full border-2 border-white shadow-lg ring-2 ring-sky-500 ring-offset-2"
                  style={{ backgroundColor: getCrimeCategoryColor(selectedIncident.crimeType) }}
                />
              </MarkerContent>
            </MapMarker>

            <ResponsiveFeatureDetail
              popup={
                <MapPopup
                  key={selectedIncident.id}
                  longitude={selectedIncident.longitude}
                  latitude={selectedIncident.latitude}
                  closeButton
                  onClose={onIncidentClear}
                  className="max-w-xs"
                >
                  <div className="pr-6">
                    <div className="text-sm font-semibold text-foreground">{selectedIncident.crimeType}</div>
                    <div className="mt-1 text-xs text-muted-foreground">{selectedIncident.address}</div>
                    <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                      <span>{formatDate(selectedIncident.date)}</span>
                      {formatCrimeTime(selectedIncident.time) && <span>{formatCrimeTime(selectedIncident.time)}</span>}
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">{selectedIncident.community}</div>
                    <div className="mt-1.5 flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: getCrimeCategoryColor(selectedIncident.crimeType) }}
                      />
                      <span className="text-xs font-medium text-foreground">
                        {getCrimeCategory(selectedIncident.crimeType)}
                      </span>
                    </div>
                  </div>
                </MapPopup>
              }
              card={<MobileCrimeFeatureCard incident={selectedIncident} onClose={onIncidentClear} />}
            />
          </>
        )}
      </SharedMap>
    </div>
  )
}

function MobileCrimeFeatureCard({ incident, onClose }: { incident: CrimeIncident; onClose: () => void }) {
  const category = getCrimeCategory(incident.crimeType)
  const categoryColor = getCrimeCategoryColor(incident.crimeType)
  const incidentTime = formatCrimeTime(incident.time)

  return (
    <MobileFeatureCard cardKey={incident.id} title={incident.crimeType} subtitle={incident.address} onClose={onClose}>
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span>{formatDate(incident.date)}</span>
        {incidentTime ? <span>{incidentTime}</span> : null}
      </div>
      <div className="mt-2 text-xs text-muted-foreground">{incident.community}</div>
      <div className="mt-3 flex items-center gap-2 rounded-md border border-border bg-muted/30 px-3 py-2">
        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: categoryColor }} />
        <span className="text-xs font-medium text-foreground">{category}</span>
      </div>
      <KeyValueRows
        className="mt-3 rounded-md border border-border bg-muted/30 px-3 py-2"
        rows={[{ label: 'File', value: incident.fileNumber }]}
      />
    </MobileFeatureCard>
  )
}
