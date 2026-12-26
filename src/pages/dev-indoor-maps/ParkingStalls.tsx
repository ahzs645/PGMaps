import { useEffect, useMemo, useState } from 'react'
import { useMap } from '@/components/ui/map'
import { MapLineLayer } from '@/components/ui/map-layers'
import { useRead } from '@/lib/state/web/hooks'
import { hatchLines, siteToMap, type CampusSite } from './campusSite'
import { keepOnGround } from './floorLayer'
import { campusSiteAtom } from './state/web'

/** Nearer than this a stall is a few pixels wide. */
const STALL_ZOOM = 16.5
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

export const stallLines = (
  site: CampusSite,
  /** Lots to leave out, by id. */
  without?: ReadonlySet<string>,
): GeoJSON.FeatureCollection<GeoJSON.MultiLineString, { lot: string }> => ({
  type: 'FeatureCollection',
  features: site.lots
    .filter(({ id }) => !without?.has(id))
    .map(({ id, name, lines, kerbs, hatched }) => ({
      type: 'Feature',
      id,
      properties: { lot: name },
      geometry: {
        type: 'MultiLineString',
        coordinates: [...lines, ...kerbs, ...hatched.flatMap(hatchLines)].map((line) =>
          line.map((point) => siteToMap(site, point)),
        ),
      },
    })),
})

function Stalls({ colour, without }: { colour: string; without?: ReadonlySet<string> }) {
  const { data: site } = useRead(campusSiteAtom)
  const data = useMemo(() => site && stallLines(site, without), [site, without])
  return (
    data && (
      <MapLineLayer
        data={data}
        sourceKey={SOURCE}
        layerOrder={9}
        color={colour}
        width={1}
        opacity={0.9}
        minZoom={STALL_ZOOM}
        interactive={false}
        sourceTolerance={0}
      />
    )
  )
}
