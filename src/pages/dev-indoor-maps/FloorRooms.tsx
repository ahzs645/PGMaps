/** The rooms and halls of a floor on a campus map from above, in place of the plain building. */
import { Button } from '@/components/ui/button'
import { MapFillLayer, MapSymbolLayer } from '@/components/ui/map-layers'
import { useRead } from '@/lib/state/web/hooks'
import { storeyName, type Storey } from './mapFloors'
import { floorOnMapAtom } from './state/storeyPlan'

/** The colours of a floor from above, by day and by night. */
const LIGHT = { room: '#ffffff', hall: '#e3ecf3', stairs: '#cbd5e1', wall: '#64748b', door: '#93c5fd' }
const DARK = { room: '#1e293b', hall: '#334155', stairs: '#475569', wall: '#cbd5e1', door: '#3b82f6' }
const colours = ({ room, hall, stairs, wall, door }: typeof LIGHT) =>
  ['match', ['get', 'part'], 'hall', hall, 'stairs', stairs, 'wall', wall, 'door', door, room] as never
export const roomTones = { light: LIGHT, dark: DARK }
const [light, night] = [colours(LIGHT), colours(DARK)]
/** Rooms only: a hall's floor is in many pieces, whose edges are not walls. */
const edges = (colour: string) => ['match', ['get', 'part'], 'room', colour, 'rgba(0, 0, 0, 0)'] as never
const [lightEdges, nightEdges] = [edges('#94a3b8'), edges('#64748b')]

export function FloorRooms({ storey, dark }: { storey: Storey; dark: boolean }) {
  const { data, error, retry } = useRead(floorOnMapAtom(storey))
  if (error)
    return (
      <div
        role="status"
        data-map-chrome=""
        className="absolute bottom-12 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-md border border-border bg-background/90 py-1 pl-2 pr-1 text-xs shadow-sm"
      >
        The rooms of {storeyName(storey)} could not be opened.
        <Button variant="ghost" size="sm" onClick={retry}>
          Try again
        </Button>
      </div>
    )
  return (
    data && (
      <>
        <MapFillLayer
          data={data.areas}
          layerOrder={12}
          interactive={false}
          fillColor={dark ? night : light}
          fillOpacity={1}
          lineColor={dark ? nightEdges : lightEdges}
          lineWidth={0.5}
        />
        <MapSymbolLayer
          data={data.names}
          layerOrder={13}
          minZoom={18}
          text={['get', 'name']}
          textSize={11}
          textColor={dark ? '#e2e8f0' : '#334155'}
          haloColor={dark ? '#0f172a' : '#ffffff'}
          haloWidth={1.25}
        />
      </>
    )
  )
}
