import { useMemo, type ReactNode } from 'react'
import { Map, MapControls, MapMarker, MapScaleBar, MarkerContent, MarkerTooltip } from '@/components/ui/map'
import { MapPaneLegend, type KeyItem } from '@/components/ui/map-key'
import { MapTableBridge, type MapTableController } from '@/components/map/useMapTable'
import { SERIES_COLORS } from './data'
import { FitStations } from './FitStations'
import { NECHAKO_COLOR, NechakoOutline, type useNechakoBoundary } from './NechakoScope'

/** What a station's marker says about it, the same on every tab. A selected one takes its chart line's colour. */
export const STATION_COLORS = { published: '#1b9e77', metadata: '#64748b' } as const

/** A water or weather station, as the shared map draws it. */
export interface MapStation {
  id: string
  /** The marker's accessible name. */
  label: string
  longitude: number
  latitude: number
  /** Has readings to chart; the others publish only their metadata. */
  published: boolean
  /** Its line's colour in the charts while it is selected. */
  selected?: string
  tooltip: ReactNode
}

function StationMarker({ station, onSelect }: { station: MapStation; onSelect: () => void }) {
  const color = station.selected ?? STATION_COLORS[station.published ? 'published' : 'metadata']
  const size = station.selected ? 25 : 18
  return (
    <MapMarker longitude={station.longitude} latitude={station.latitude} anchor="center">
      <MarkerContent style={{ zIndex: station.selected ? 10 : 0 }}>
        <button
          type="button"
          aria-label={station.label}
          aria-pressed={Boolean(station.selected)}
          onClick={onSelect}
          className="flex items-center justify-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
          style={{ width: size, height: size }}
        >
          <svg width="100%" height="100%" viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
            <circle
              cx={size / 2}
              cy={size / 2}
              r={station.selected ? 10 : 8}
              stroke={color}
              strokeWidth={station.selected ? 5 : 2}
              fill={color}
              fillOpacity={0.25}
            />
          </svg>
        </button>
      </MarkerContent>
      <MarkerTooltip>{station.tooltip}</MarkerTooltip>
    </MapMarker>
  )
}

/**
 * The one map behind the water and weather tabs. A tab hands it the stations to draw; the map itself,
 * its view, marker styles and legend stay as they are from one tab to the next.
 */
export function StationMap({
  stations,
  all,
  onSelect,
  boundary,
  table,
}: {
  /** The stations the tab's filters leave. */
  stations: readonly MapStation[]
  /** Every station of the tab, for the fit button. */
  all: readonly { longitude: number; latitude: number }[]
  onSelect: (id: string) => void
  boundary: ReturnType<typeof useNechakoBoundary>
  table: MapTableController
}) {
  // Later markers are drawn on top.
  const ordered = useMemo(
    () => [...stations].sort((a, b) => Number(Boolean(a.selected)) - Number(Boolean(b.selected))),
    [stations],
  )
  const legend: KeyItem[] = [
    { label: 'Selected', color: SERIES_COLORS[0] },
    { label: 'Readings published', color: STATION_COLORS.published },
    ...(stations.some((station) => !station.published)
      ? [{ label: 'Metadata only', color: STATION_COLORS.metadata }]
      : []),
    ...(boundary.boundary ? [{ label: 'Nechako watershed', color: NECHAKO_COLOR, shape: 'line' as const }] : []),
  ]
  return (
    <Map
      center={[-124, 53.7]}
      zoom={5.4}
      controls={
        <MapControls position="top-right" showZoom showCompass={false}>
          <FitStations stations={all} fitOnLoad />
        </MapControls>
      }
      deferResize={table.deferResize}
    >
      <MapTableBridge table={table} />
      <MapScaleBar position="bottom-left" />
      <NechakoOutline boundary={boundary.boundary} />
      {ordered.map((station) => (
        <StationMarker key={station.id} station={station} onSelect={() => onSelect(station.id)} />
      ))}
      <MapPaneLegend legend={{ title: 'Map', items: legend }} />
    </Map>
  )
}
