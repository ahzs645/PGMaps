import { useEffect, useMemo, useState } from 'react'
import { useAtomValue } from '@effect/atom-react'
import type { ExpressionSpecification } from 'maplibre-gl'
import { useMap } from '@/components/ui/map'
import { MapLineLayer } from '@/components/ui/map-layers'
import type { Point } from '@/lib/mapSheet/drawOps'
import { useRead } from '@/lib/state/web/hooks'
import { hatchLines, siteToMap, type CampusSite } from './campusSite'
import { keepOnGround } from './floorLayer'
import { buildingLookAtom } from './state/buildingLook'
import { campusSiteAtom } from './state/web'
import { useDark } from './useDark'

/** Nearer than this a stall is a few pixels wide. */
const STALL_ZOOM = 16.5
const SOURCE = 'parking-stalls'
/** Worn white paint, as in "Real materials". From zoom 19 a line has its own 10 cm. */
const PAINT = { light: '#fbfbf8', dark: '#c4c4bd' }
const YELLOW = { light: '#e9c23f', dark: '#ae9138' }
const PAINT_WIDTH: ExpressionSpecification = ['interpolate', ['exponential', 2], ['zoom'], 17, 0.7, 19, 1.2, 21, 4.6]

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
): GeoJSON.FeatureCollection<GeoJSON.MultiLineString, { lot: string; yellow: boolean }> => ({
  type: 'FeatureCollection',
  features: site.lots
    .filter(({ id }) => !without?.has(id))
    .flatMap(({ id, name, lines, kerbs, hatched, yellow }) => {
      const stripes = (isYellow: boolean) =>
        hatched.filter((_, i) => yellow.includes(i) === isYellow).flatMap((patch) => hatchLines(patch))
      const feature = (isYellow: boolean, drawn: Point[][]) => ({
        type: 'Feature' as const,
        id: isYellow ? id + '-yellow' : id,
        properties: { lot: name, yellow: isYellow },
        geometry: {
          type: 'MultiLineString' as const,
          coordinates: drawn.map((line) => line.map((point) => siteToMap(site, point))),
        },
      })
      const own = feature(false, [...lines, ...kerbs, ...stripes(false)])
      return yellow.length ? [own, feature(true, stripes(true))] : [own]
    }),
})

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
        color={painted ? ['case', ['get', 'yellow'], YELLOW[theme], PAINT[theme]] : colour}
        width={painted ? PAINT_WIDTH : 1}
        opacity={0.9}
        minZoom={STALL_ZOOM}
        interactive={false}
        sourceTolerance={0}
      />
    )
  )
}
