import { useMemo, type ReactNode } from 'react'
import { useClearOfSheets } from '@/components/map/useClearOfSheets'
import { Map as BaseMap, MapControls } from '@/components/ui/map'
import { useFlyToSelection } from '@/components/ui/map-fly-to'
import { MapCircleLayer } from '@/components/ui/map-layers'
import { LegendItem, MapLegendNote, MapLegendPanel } from '@/components/ui/map-panels'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { STAGES, type BikeParking, type Centre } from '@/lib/bikeParking/types'
import { DOOR_COLOR, heldText, STAGE_LOOK } from './look'

const collection = (points: { point: [number, number]; properties: object }[]): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: points.map(({ point, properties }, id) => ({
    type: 'Feature',
    id,
    properties: { id, ...properties },
    geometry: { type: 'Point', coordinates: point },
  })),
})

const boundsOf = ({ door, sites }: Centre) => {
  const points = [...door, ...sites].map(({ point }) => point)
  const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)]
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as [number, number, number, number]
}

type Props = {
  parking: BikeParking
  centre: Centre
  selected: number | null
  onSelect: (site: number) => void
  children?: ReactNode
}

export function ParkingMap({ parking, centre, selected, onSelect, children }: Props) {
  const doors = useMemo(() => {
    const most = Math.max(...centre.door.map(({ weight }) => weight))
    return collection(
      centre.door.map(({ point, weight }) => ({
        point,
        properties: { size: most > 1 ? 3 + 9 * Math.sqrt(weight / most) : 3 },
      })),
    )
  }, [centre])
  const sites = useMemo(
    () => collection(centre.sites.map(({ point, stage }) => ({ point, properties: { stage } }))),
    [centre],
  )
  const site = selected === null ? null : centre.sites[selected]
  return (
    <BaseMap
      key={centre.id}
      bounds={boundsOf(centre)}
      fitBoundsOptions={{ padding: 60, maxZoom: 16 }}
      controls={<MapControls position="top-right" showLocate showFullscreen />}
      attributionControl={{ compact: true, customAttribution: '© OpenStreetMap, City of Prince George' }}
    >
      <Views point={site?.point ?? null} />
      {children}
      <MapCircleLayer data={doors} layerOrder={10} color={DOOR_COLOR} radius={['get', 'size']} opacity={0.35} />
      <MapCircleLayer
        data={sites}
        layerOrder={20}
        pickPriority={1}
        color={[
          'match',
          ['get', 'stage'],
          ...STAGES.flatMap((stage) => [stage, STAGE_LOOK[stage].color]),
          STAGE_LOOK[3].color,
        ]}
        radius={10}
        strokeColor="#ffffff"
        strokeWidth={2}
        selectedId={selected}
        onFeatureClick={(id) => onSelect(Number(id))}
        hoverHtml={({ id }) => {
          const { name, stage, served, held } = centre.sites[Number(id)]
          return mapTooltipHtml({
            title: `${Number(id) + 1}. ${name}`,
            subtitle: `${STAGE_LOOK[stage].label} · ${heldText(held)}`,
            footer: `${Math.round(served * 100)}% served with the sites before it`,
          })
        }}
      />
      <MapLegendPanel title={centre.name} collapsible defaultCollapsed="mobile">
        {STAGES.filter((stage) => centre.sites.some((one) => one.stage === stage)).map((stage) => (
          <LegendItem key={stage} label={STAGE_LOOK[stage].label} color={STAGE_LOOK[stage].color} />
        ))}
        <LegendItem label={centre.kind === 'licences' ? 'Licensed business' : 'Building, by size'} color={DOOR_COLOR} />
        <MapLegendNote>
          Corners and buildings to look near, not exact spots. A walk of {parking.walk.near} m or less counts in full.
        </MapLegendNote>
      </MapLegendPanel>
    </BaseMap>
  )
}

function Views({ point }: { point: [number, number] | null }) {
  useClearOfSheets()
  useFlyToSelection(point && { longitude: point[0], latitude: point[1] }, { zoom: 16.5, mode: 'ease' })
  return null
}
