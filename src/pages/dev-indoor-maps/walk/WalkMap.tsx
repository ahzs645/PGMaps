/**
 * The campus map of the walk, to go somewhere else: a click sets the walker down there, outdoors or on the floor that is
 * chosen. It is loaded when it is first opened.
 */
import { useEffect, useEffectEvent, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { SelectField } from '@/components/ui/form-field'
import { Map, MapControls, useMap } from '@/components/ui/map'
import { MapMarker, MarkerContent } from '@/components/ui/map-markers'
import { MapKeyboardPlacement } from '@/components/ui/map-sketch'
import { useRead } from '@/lib/state/web/hooks'
import { buildingNames } from '../campusLabels'
import { CampusRoads } from '../CampusRoads'
import { buildingShapes } from '../campusSite'
import { FloorRooms } from '../FloorRooms'
import { BuildingSigns, MapBuildings } from '../MapBuildings'
import { storeyName, storeysOf, venueNames, venues, type Storey } from '../mapFloors'
import { floorOnMapAtom, floorOnMapIdle } from '../state/storeyPlan'
import { campusSiteAtom } from '../state/web'
import { useDark } from '../useDark'
import { spots, type Spot } from './address'
import { buildingAt, firstFloor, lookFrom, standsOn } from './teleport'

const OUTDOORS = 'outdoors'
const groups = venues.map((venue) => ({
  name: venueNames[venue],
  storeys: storeysOf(venue, ['B', '1', '2', '3', '4']) as Storey[],
}))

function Clicks({ onClick }: { onClick: (at: { lng: number; lat: number }) => void }) {
  const { map, isLoaded } = useMap()
  const clicked = useEffectEvent(onClick)
  useEffect(() => {
    if (!map || !isLoaded) return
    const click = ({ lngLat }: { lngLat: { lng: number; lat: number } }) =>
      clicked({ lng: lngLat.lng, lat: lngLat.lat })
    map.on('click', click)
    map.getCanvas().style.cursor = 'crosshair'
    return () => void map.off('click', click)
  }, [map, isLoaded])
  return null
}

export default function WalkMap({
  here,
  onGo,
  onClose,
}: {
  /** Where the walker stood as this was opened. */
  here: Spot
  onGo: (spot: Spot) => void
  onClose: () => void
}) {
  const dark = useDark()
  const press = useMemo(() => (window.matchMedia('(pointer: coarse)').matches ? 'Tap' : 'Click'), [])
  const [storey, setStorey] = useState<Storey | undefined>(here.floor)
  const [said, setSaid] = useState<string>()
  const { data: rooms } = useRead(storey ? floorOnMapAtom(storey) : floorOnMapIdle)
  const { data: site } = useRead(campusSiteAtom)
  const outlines = useMemo(() => site && buildingShapes(site), [site])
  const show = (next: Storey | undefined, why?: string) => {
    setStorey(next)
    setSaid(why)
  }
  function choose({ lng, lat }: { lng: number; lat: number }) {
    const spot = { lng, lat, bearing: here.bearing }
    if (storey) {
      if (!rooms) return
      if (standsOn(rooms, lng, lat)) {
        return onGo({ ...spot, bearing: lookFrom(rooms, lng, lat, here.bearing), floor: storey })
      }
      return setSaid(`${storeyName(storey)} is not there. ${press} a room or a hall, or choose another floor.`)
    }
    const building = outlines && buildingAt(outlines, lng, lat)
    if (!building) return onGo(spot)
    const floor = firstFloor(building)
    const name = buildingNames[building] ?? `Building ${Number(building)}`
    if (floor) return show(floor, `${storeyName(floor)} of ${name} is open. ${press} where to stand.`)
    setSaid(`There is no drawing of the inside of ${name}. ${press} the ground beside it.`)
  }
  const sameSpot = storey && storey !== here.floor && rooms && standsOn(rooms, here.lng, here.lat)
  return (
    <DialogShell
      size="xl"
      title="Go somewhere else"
      subtitle={`You are ${here.floor ? 'on ' + storeyName(here.floor) : 'outdoors'}, at the red dot`}
      onClose={onClose}
      bodyClassName="p-0 sm:p-0"
      toolbar={
        <div className="space-y-2">
          <div className="flex flex-wrap items-end gap-2">
            <SelectField
              label="Floor"
              value={storey ?? OUTDOORS}
              onValueChange={(next) => show(next === OUTDOORS ? undefined : (next as Storey))}
            >
              <option value={OUTDOORS}>Outdoors</option>
              {groups.map(({ name, storeys }) => (
                <optgroup key={name} label={name}>
                  {storeys.map((one) => (
                    <option key={one} value={one}>
                      {storeyName(one)}
                    </option>
                  ))}
                </optgroup>
              ))}
            </SelectField>
            <SelectField
              label="Place"
              value=""
              onValueChange={(id) => {
                const spot = spots.find((one) => one.id === id)
                if (spot) onGo(spot)
              }}
            >
              <option value="">Choose a place</option>
              {spots.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </SelectField>
            {sameSpot && (
              <Button
                onClick={() =>
                  onGo({
                    lng: here.lng,
                    lat: here.lat,
                    bearing: lookFrom(rooms, here.lng, here.lat, here.bearing),
                    floor: storey,
                  })
                }
              >
                Same spot on {storeyName(storey)}
              </Button>
            )}
          </div>
          <p role="status" className="text-sm text-muted-foreground">
            {said ??
              (storey
                ? rooms
                  ? `${press} a room or a hall to stand there.`
                  : `Opening ${storeyName(storey)}…`
                : `${press} the ground to stand there, or a building to open its first floor.`)}
          </p>
        </div>
      }
    >
      <div className="relative h-[max(16rem,calc(90dvh-15rem))]" data-walk-map={storey ?? OUTDOORS}>
        <Map
          center={[here.lng, here.lat]}
          zoom={here.floor ? 19 : 17}
          minZoom={14}
          maxZoom={21}
          controls={<MapControls position="bottom-right" showCompass />}
        >
          <CampusRoads dark={dark} real={false} />
          <MapBuildings dark={dark} />
          {storey && <FloorRooms storey={storey} dark={dark} />}
          <BuildingSigns names={false} cursor="crosshair" />
          <MapMarker longitude={here.lng} latitude={here.lat} rotation={here.bearing} rotationAlignment="map">
            <MarkerContent>
              <span role="img" aria-label="You are here" className="pointer-events-none relative block size-5">
                <span className="absolute left-1/2 top-0 h-0 w-0 -translate-x-1/2 -translate-y-[62%] border-x-[7px] border-b-[12px] border-x-transparent border-b-red-600" />
                <span className="block size-5 rounded-full border-[3px] border-white bg-red-600 shadow-md" />
              </span>
            </MarkerContent>
          </MapMarker>
          <Clicks onClick={choose} />
          <MapKeyboardPlacement active onPlace={([lng, lat]) => choose({ lng, lat })} />
        </Map>
      </div>
    </DialogShell>
  )
}
