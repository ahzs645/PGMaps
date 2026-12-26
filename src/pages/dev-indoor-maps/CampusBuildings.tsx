import { useMemo } from 'react'
import { useMap } from '@/components/ui/map'
import { MapFillLayer } from '@/components/ui/map-layers'
import { useRead } from '@/lib/state/web/hooks'
import { siteToMap, type CampusSite } from './campusSite'
import { outsideOf } from './outsideGroups'
import { campusSiteAtom } from './state/web'

/** The building of campus the basemap does not have: Facilities Management. */
const missing = ['20']
/** Those that `CampusModel` stands up. */
const standing = new Set(outsideOf('site').map(({ building }) => building))

export const missingBuildings = (
  site: CampusSite,
  /** Buildings to leave out, by number. */
  without?: ReadonlySet<string>,
): GeoJSON.FeatureCollection<GeoJSON.MultiPolygon, { id: string }> => ({
  type: 'FeatureCollection',
  features: site.buildings
    .filter(({ id }) => missing.includes(id) && !without?.has(id))
    .map(({ id, parts }) => ({
      type: 'Feature',
      properties: { id },
      geometry: {
        type: 'MultiPolygon',
        coordinates: parts.map((part) => part.map((ring) => ring.map((at) => siteToMap(site, at)))),
      },
    })),
})

/** Draws them as the basemap draws the buildings beside them. */
export function CampusBuildings({ dark, without }: { dark: boolean; without?: ReadonlySet<string> }) {
  const { map, isLoaded } = useMap()
  const { data: site } = useRead(campusSiteAtom)
  const data = useMemo(
    () => site && missingBuildings(site, new Set([...standing, ...(without ?? [])])),
    [site, without],
  )
  const own = isLoaded && map?.getLayer('building') ? map.getPaintProperty('building', 'fill-color') : undefined
  return (
    data && (
      <MapFillLayer
        data={data}
        layerOrder={8}
        fillColor={(own as string | undefined) ?? (dark ? '#2c3444' : '#e4e4e2')}
        fillOpacity={1}
        lineWidth={0}
        minZoom={14}
        interactive={false}
      />
    )
  )
}
