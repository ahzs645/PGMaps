import { useEffect, useMemo, useState } from 'react'
import { useAtomValue } from '@effect/atom-react'
import { useMap } from '@/components/ui/map'
import { MapLineLayer } from '@/components/ui/map-layers'
import { useRead } from '@/lib/state/web/hooks'
import { stallLines } from './campusSite'
import { keepOnGround } from './floorLayer'
import { stallPaint, stallWidth, STALL_ZOOM } from './groundLook'
import { buildingLookAtom } from './state/buildingLook'
import { campusSiteAtom } from './state/web'
import { useDark } from './useDark'

const SOURCE = 'parking-stalls'

/** Every lot's painted lines, stripes and planted islands, once the map is close enough to tell them apart. */
export function ParkingStalls({ colour, without }: { colour: string; without?: ReadonlySet<string> }) {
  const { map, isLoaded } = useMap()
  // Once near, the drawing stays: the layer has its own smallest zoom.
  const [near, setNear] = useState(false)
  useEffect(() => {
    if (!map || !isLoaded || near) return
    const read = () => setNear(map.getZoom() >= STALL_ZOOM - 0.5)
    read()
    map.on('zoom', read)
    return () => {
      map.off('zoom', read)
    }
  }, [map, isLoaded, near])
  useEffect(
    () => (map && isLoaded && near ? keepOnGround(map, 'line-shared-' + SOURCE) : undefined),
    [map, isLoaded, near],
  )
  return near && <Stalls colour={colour} without={without} />
}

function Stalls({ colour, without }: { colour: string; without?: ReadonlySet<string> }) {
  const { data: site } = useRead(campusSiteAtom)
  const theme = useDark() ? 'dark' : 'light'
  // A past year, which leaves lots out, is drawn in its own colours whatever the look.
  const painted = useAtomValue(buildingLookAtom) === 'real' && !without
  const data = useMemo(() => site && stallLines(site, without), [site, without])
  return (
    data && (
      <MapLineLayer
        data={data}
        sourceKey={SOURCE}
        layerOrder={9}
        color={painted ? stallPaint[theme] : colour}
        width={painted ? stallWidth : 1}
        opacity={0.9}
        minZoom={STALL_ZOOM}
        interactive={false}
        sourceTolerance={0}
      />
    )
  )
}
