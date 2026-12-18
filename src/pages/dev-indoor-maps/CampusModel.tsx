import { useEffect } from 'react'
import { useMap } from '@/components/ui/map'
import { MapTerrain } from '@/components/ui/map-layers'
import { MAPTERHORN_DEM } from '@/lib/geo/mapterhorn'
import { sceneLayer } from '@/lib/geo/sceneLayers'
import { useRead } from '@/lib/state/web/hooks'
import { buildingVertices } from './campusBuildings'
import { drawnRgb } from './presentation'
import { roofVertices, SPORT_DATUM } from './sportCentre'
import { buildingsAtom, roofAtom } from './state/web'

/**
 * The campus's ground in 3D. Mapterhorn's tiles and the LidarBC terrain the buildings were cut from
 * agree here within 0.3 m for nine cells in ten (docs/indoor-maps.md), so a building built from one
 * stands on the other. The relief is shaded on the street map only: imagery has its own shadows.
 */
export function CampusGround({ shaded, dark }: { shaded: boolean; dark: boolean }) {
  return (
    <MapTerrain
      id="unbc-ground"
      dem={MAPTERHORN_DEM}
      terrain
      hillshade={shaded}
      hillshadeIntensity={dark ? 0.35 : 0.3}
      hillshadeShadowColor={dark ? '#000000' : '#3d4a44'}
    />
  )
}

// A roof and a wall of the City's and the drawing's blue, and the Sport Centre's teal, seen as the
// drawings are in dark appearance.
const ROOF = [196, 219, 227]
const WALL = [132, 160, 171]

function seenAsDrawn(vertices: Float32Array, dark: boolean) {
  if (dark)
    for (let i = 3; i < vertices.length; i += 6) {
      const rgb = drawnRgb([vertices[i] * 255, vertices[i + 1] * 255, vertices[i + 2] * 255], true)
      for (let k = 0; k < 3; k++) vertices[i + k] = rgb[k] / 255
    }
  return vertices
}

/** Every building the LiDAR gives, at its own elevation on the ground above. */
export function CampusModel({ dark }: { dark: boolean }) {
  const { map, isLoaded } = useMap()
  const buildings = useRead(buildingsAtom)
  const sport = useRead(roofAtom)
  useEffect(() => {
    if (!map || !isLoaded) return
    const layers = [
      ...(buildings.data ?? []).map((b) =>
        sceneLayer(
          'unbc-building-' + b.feature,
          b.center,
          buildingVertices(b, drawnRgb(ROOF, dark), drawnRgb(WALL, dark)),
        ),
      ),
      ...(sport.data
        ? [sceneLayer('unbc-sport-roof', sport.data.center, seenAsDrawn(roofVertices(sport.data, SPORT_DATUM), dark))]
        : []),
    ]
    for (const layer of layers) map.addLayer(layer)
    return () => {
      for (const { id } of layers) if (map.getLayer(id)) map.removeLayer(id)
    }
  }, [map, isLoaded, buildings.data, sport.data, dark])
  const missing = [buildings.error && 'Main building', sport.error && 'Sport Centre'].filter(Boolean)
  return missing.length ? (
    <div role="status" className="absolute left-3 top-32 rounded-lg border bg-background p-2 text-xs shadow">
      {missing.join(' and ')} could not be drawn
    </div>
  ) : null
}
