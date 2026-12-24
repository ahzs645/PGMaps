import { useMemo } from 'react'
import { KeyRound, Lock, Siren } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { MapLineLayer } from '@/components/ui/map-layers'
import { MapMarker, MarkerContent } from '@/components/ui/map-markers'
import { useRead } from '@/lib/state/web/hooks'
import type { FittedTransformation } from '../dev-georeference/transforms'
import { openingOf } from './doorPlaces'
import { shutColour } from './drawShut'
import { venueFrame, type Storey } from './mapFloors'
import type { ShutPlace } from './shutPlaces'
import { floorShapesAtom } from './state/access'

/** From further out, more badges than this would cover the campus. They show as the map comes closer. */
const FEW = 8
const icons = { shut: Lock, fob: KeyRound, emergency: Siren, out: Lock }

/** The entrances that are shut, seen from outside: each door in red where it is, with a badge to tap. */
export function ShutEntrances({
  shut,
  fit,
  near,
  onOpen,
}: {
  shut: readonly ShutPlace[]
  fit: FittedTransformation
  /** Close enough for a door's own width to be seen, so its drawing is worth reading. */
  near: boolean
  onOpen: (id: string) => void
}) {
  const entrances = useMemo(() => shut.filter((place) => place.kind === 'entrance'), [shut])
  const frame = useMemo(() => venueFrame('main', fit), [fit])
  const floors = [...new Set(entrances.map((place) => place.floor))]
  return (
    <>
      {near &&
        floors.map((floor) => (
          <Doors key={floor} floor={floor} doors={entrances.filter((e) => e.floor === floor)} at={frame.at} />
        ))}
      {(near || entrances.length <= FEW ? entrances : []).map((place) => {
        const [longitude, latitude] = frame.at(...place.at)
        const Icon = icons[place.look]
        return (
          <MapMarker key={place.id} longitude={longitude} latitude={latitude} anchor="bottom">
            <MarkerContent>
              <Button
                size="icon-xs"
                className="mb-1 rounded-full border border-white text-white shadow"
                style={{ background: shutColour(place.look) }}
                aria-label={place.title + ' · ' + place.state}
                title={place.title + ' · ' + place.state}
                onClick={() => onOpen(place.id)}
              >
                <Icon />
              </Button>
            </MarkerContent>
          </MapMarker>
        )
      })}
    </>
  )
}

function Doors({
  floor,
  doors,
  at,
}: {
  floor: Storey
  doors: readonly ShutPlace[]
  at: (x: number, z: number) => [number, number]
}) {
  const { data: shapes } = useRead(floorShapesAtom(floor))
  const data = useMemo<GeoJSON.FeatureCollection | undefined>(() => {
    const lines = doors.flatMap((door): GeoJSON.Feature[] => {
      const opening = shapes && openingOf(shapes.openings, { at: door.at, kind: 'entrance' })
      return opening
        ? [
            {
              type: 'Feature',
              properties: { colour: shutColour(door.look) },
              geometry: { type: 'LineString', coordinates: opening.map(([x, z]) => at(x, z)) },
            },
          ]
        : []
    })
    return lines.length ? { type: 'FeatureCollection', features: lines } : undefined
  }, [shapes, doors, at])
  return (
    data && (
      <>
        <MapLineLayer data={data} layerOrder={28} color="#ffffff" width={8} interactive={false} sourceTolerance={0} />
        <MapLineLayer
          data={data}
          layerOrder={29}
          color={['get', 'colour']}
          width={5}
          interactive={false}
          sourceTolerance={0}
        />
      </>
    )
  )
}
