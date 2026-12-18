import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync } from 'fflate'
import { useEffect, useMemo, useState } from 'react'
import { useMap } from '@/components/ui/map'
import { MapTerrain } from '@/components/ui/map-layers'
import { MAPTERHORN_DEM } from '@/lib/geo/mapterhorn'
import { sceneLayer } from '@/lib/geo/sceneLayers'
import type { ReadonlyRef } from '@/lib/readonlyRef'
import { useRead } from '@/lib/state/web/hooks'
import type { FittedTransformation } from '../dev-georeference/transforms'
import type { Outline } from './campus'
import exteriorUrl from './campus-exterior.bin?url&inline'
import { buildingVertices } from './campusBuildings'
import type { FloorPicker } from './FloorLayers'
import { shellGround, shellVertices, terrainOffset, venueFrame, type Frame, type Venue } from './mapFloors'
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

// prepare-exterior.py opens the courtyards in the pinned visitor shell. Decode
// once with the map chunk so the uncut slab never flashes while zooming out.
const exterior: Outline = decodeOpenIndoorDrawing(
  gunzipSync(Uint8Array.from(atob(exteriorUrl.split(',')[1]), (c) => c.charCodeAt(0))),
)

function seenAsDrawn(vertices: Float32Array, dark: boolean) {
  if (dark)
    for (let i = 3; i < vertices.length; i += 6) {
      const rgb = drawnRgb([vertices[i] * 255, vertices[i + 1] * 255, vertices[i + 2] * 255], true)
      for (let k = 0; k < 3; k++) vertices[i + k] = rgb[k] / 255
    }
  return vertices
}

/** Draw immediately with the local estimate. Take one complete reading per alignment,
 * then keep it across zooms even when the terrain tiles change resolution or leave view. */
function useShellGround(frame: Frame) {
  const { map, isLoaded } = useMap()
  const [sample, setSample] = useState<{ frame: Frame; ground: NonNullable<ReturnType<typeof shellGround>> }>()
  useEffect(() => {
    if (!map || !isLoaded || sample?.frame === frame) return
    const read = () => {
      if (map.isMoving() || !map.getTerrain()) return
      const ground = shellGround(exterior, frame, (at) => map.queryTerrainElevation(at))
      if (ground) {
        map.off('idle', read)
        setSample({ frame, ground })
      }
    }
    map.on('idle', read)
    read()
    return () => {
      map.off('idle', read)
    }
  }, [map, isLoaded, frame, sample])
  return sample?.frame === frame ? sample.ground : undefined
}

/** Keep each exterior underneath its floor, even if the exterior finishes loading last. */
function useExterior(
  id: string,
  venue: Venue,
  mesh: { center: [number, number]; vertices: Float32Array } | undefined,
  floors: ReadonlyRef<FloorPicker>,
) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!map || !isLoaded || !mesh) return
    const opacity = () => 1 - (floors.current?.cover(venue) ?? 0) ** 2
    const offsetMetres = () => terrainOffset(venue, map.getCenterElevation())
    const layer = sceneLayer(id, mesh.center, mesh.vertices, 0, { opacity, offsetMetres })
    map.addLayer(
      layer,
      map.getLayersOrder().find((key) => key.startsWith('unbc-floor-')),
    )
    return () => {
      if (map.getLayer(id)) map.removeLayer(id)
    }
  }, [map, isLoaded, id, venue, mesh, floors])
}

/** The main campus has a visitor shell. The two separate facilities have interior drawings only. */
export function CampusModel({
  fit,
  dark,
  floors,
}: {
  fit: FittedTransformation
  dark: boolean
  floors: ReadonlyRef<FloorPicker>
}) {
  const buildings = useRead(buildingsAtom)
  const sport = useRead(roofAtom)
  const frame = useMemo(() => venueFrame('main', fit), [fit])
  const ground = useShellGround(frame)
  const main = useMemo(
    () => ({ center: frame.at(0, 0), vertices: shellVertices(exterior, frame, dark, ground) }),
    [frame, dark, ground],
  )
  const lab = useMemo(() => {
    const building = buildings.data?.find((b) => b.feature === 187629)
    return (
      building && {
        center: building.center,
        vertices: buildingVertices(building, drawnRgb(ROOF, dark), drawnRgb(WALL, dark)),
      }
    )
  }, [buildings.data, dark])
  const centre = useMemo(
    () =>
      sport.data && {
        center: sport.data.center,
        vertices: seenAsDrawn(roofVertices(sport.data, SPORT_DATUM), dark),
      },
    [sport.data, dark],
  )
  useExterior('unbc-building-187676', 'main', main, floors)
  useExterior('unbc-building-187629', '11', lab, floors)
  useExterior('unbc-sport-roof', '14', centre, floors)
  const missing = [
    (buildings.error || (buildings.data && !lab)) && 'Forestry Laboratory',
    sport.error && 'Sport Centre',
  ].filter(Boolean)
  return missing.length ? (
    <div role="status" className="absolute left-3 top-32 rounded-lg border bg-background p-2 text-xs shadow">
      {missing.join(' and ')} could not be drawn
    </div>
  ) : null
}
