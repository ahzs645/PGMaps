import { useEffect } from 'react'
import { useMap } from '@/components/ui/map'
import roads from './campus-roads.json'

const SOURCE = 'campus-roads'
const CASE = 'campus-roads-case'
const FILL = 'campus-roads-fill'
/** The basemap's first road fill. Before it, a road covers the edges of the one it joins and lies under its middle. */
const ROAD_FILL = 'road_service_fill'

/** Roads on campus that the basemap does not have, as part of the basemap's own. */
export function CampusRoads({ dark }: { dark: boolean }) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!map || !isLoaded || !map.getLayer(ROAD_FILL) || map.getSource(SOURCE)) return
    map.addSource(SOURCE, { type: 'geojson', data: roads as GeoJSON.FeatureCollection, tolerance: 0 })
    // The colours of a minor road, such as Campus Ring Road, in the basemap.
    map.addLayer(
      {
        id: CASE,
        type: 'line',
        source: SOURCE,
        minzoom: 15,
        paint: { 'line-color': dark ? '#414758' : '#dddddd', 'line-width': 2 },
      },
      ROAD_FILL,
    )
    map.addLayer(
      {
        id: FILL,
        type: 'fill',
        source: SOURCE,
        minzoom: 15,
        paint: { 'fill-color': dark ? '#414758' : '#fdfdfd' },
      },
      ROAD_FILL,
    )
    return () => {
      for (const id of [FILL, CASE]) if (map.getLayer(id)) map.removeLayer(id)
      if (map.getSource(SOURCE)) map.removeSource(SOURCE)
    }
  }, [map, isLoaded, dark])
  return null
}
