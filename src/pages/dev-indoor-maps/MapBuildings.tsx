/** The campus's buildings on a map from above: their outlines, and their numbers as signs. For the photo map and the walk's. */
import { useMemo } from 'react'
import { MapFillLayer } from '@/components/ui/map-layers'
import { useRead } from '@/lib/state/web/hooks'
import { BuildingNumbers } from './BuildingNumbers'
import { buildingShapes } from './campusSite'
import { buildingPlaces } from './photos/handPlacing'
import { campusSiteAtom } from './state/web'

export function MapBuildings({ dark }: { dark: boolean }) {
  const { data: site } = useRead(campusSiteAtom)
  const data = useMemo(() => site && buildingShapes(site), [site])
  return (
    data && (
      <MapFillLayer
        data={data}
        layerOrder={8}
        fillColor={dark ? '#334155' : '#e2e2df'}
        fillOpacity={0.9}
        lineColor={dark ? '#64748b' : '#a3a3a0'}
        lineWidth={1}
        interactive={false}
      />
    )
  )
}

/** Signs only: a click on one is a click on the building under it. */
export function BuildingSigns({ names, cursor }: { names: boolean; cursor?: 'crosshair' }) {
  const { data: site } = useRead(campusSiteAtom)
  const numbers = useMemo(() => site && buildingPlaces(site), [site])
  return numbers && <BuildingNumbers numbers={numbers} names={names ? 'room' : 'hover'} cursor={cursor} />
}
